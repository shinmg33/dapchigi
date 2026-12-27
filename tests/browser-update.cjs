// Real service-worker upgrades on an isolated local origin, never the user's profile.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const oldNames=['index.html','app.js','floating-answers.js','pwa.js','sw.js','offline-data.js','version.json','style.css','discussion.js','admin.html','admin.js','bank-editor.html','bank-editor.js','exam-editor.js','exam-cloud.js','cloud-sync.js','sync-core.js','manifest.webmanifest'];
const baseline=process.env.DAPCHIGI_OLD_REF||'725b6387abe2c9c9bfd11108649a63d2dfaa8da0';
const old=Object.fromEntries(oldNames.map(n=>[n,execFileSync('git',['show',baseline+':'+n],{cwd:root,maxBuffer:60*1024*1024})]));
const offline=JSON.parse(fs.readFileSync(path.join(root,'offline-data.js'),'utf8').replace(/^globalThis.DAPCHIGI_OFFLINE = /,'').replace(/;\s*$/,''));
const currentVersion=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
const futureVersion=currentVersion.split('.').map((n,i)=>i===2?Number(n)+1:n).join('.');
const nextHash=offline.version==='aaaaaaaaaaaaaaaa'?'bbbbbbbbbbbbbbbb':'aaaaaaaaaaaaaaaa';
let phase='old',bad=false;
const changed={version:'ee00ee00ee00ee00',appVersion:currentVersion,appHash:offline.appHash,questionHash:'aaaabbbbccccdddd'};
const types={'.js':'application/javascript','.json':'application/json','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\//,'')||'index.html';
 if(name.includes('..')){res.writeHead(400);res.end();return;}
 if(bad&&name==='version.json'){res.writeHead(503);res.end();return;}
 let body;
 if(name==='cloud-config.js')body=Buffer.from('window.DAPCHIGI_CLOUD=null;');
 else if(phase==='questions'&&name==='offline-data.js')body=Buffer.from('globalThis.DAPCHIGI_OFFLINE = '+JSON.stringify({...offline,...changed})+';\n');
 else if(phase==='questions'&&name==='version.json')body=Buffer.from(JSON.stringify(changed));
 else if(phase==='questions'&&name==='question-bank.js')body=Buffer.concat([fs.readFileSync(path.join(root,name)),Buffer.from('\n// Simulated question update.\n')]);
 else if(phase==='same'&&name==='sw.js')body=Buffer.concat([fs.readFileSync(path.join(root,name)),Buffer.from('\n// Reinstalled worker, identical application release.\n')]);
 else if(phase==='stale'&&name==='sw.js')body=Buffer.concat([fs.readFileSync(path.join(root,name)),Buffer.from('\n// CDN returned an older application release.\n')]);
 else if(phase==='stale'&&name==='offline-data.js')body=Buffer.from('globalThis.DAPCHIGI_OFFLINE = '+JSON.stringify({...offline,version:'cccccccccccccccc',appVersion:'0.9.0'})+';\n');
 else if(phase==='stale'&&name==='version.json')body=Buffer.from(JSON.stringify({version:'cccccccccccccccc',appVersion:'0.9.0'}));
 else if(phase==='old'&&old[name])body=old[name];
 else if(phase==='future'&&name==='offline-data.js')body=Buffer.from('globalThis.DAPCHIGI_OFFLINE = '+JSON.stringify({...offline,version:nextHash,appVersion:futureVersion,appHash:'f1f1f1f1f1f1f1f1'})+';\n');
 else if(phase==='future'&&name==='version.json')body=Buffer.from(JSON.stringify({version:nextHash,appVersion:futureVersion,appHash:'f1f1f1f1f1f1f1f1',questionHash:offline.questionHash}));
 else {
  const file=path.join(root,name);
  if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
  body=fs.readFileSync(file);
 }
 res.writeHead(200,{'Content-Type':types[path.extname(name)]||'application/octet-stream','Content-Length':body.length,'Cache-Control':'no-store'});res.end(body);
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}/`;
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
  const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  async function menu(open){
   if(await page.locator('#toggleSettings').count()){
    if((await page.locator('#toggleSettings').getAttribute('aria-expanded')==='true')!==open)await page.locator('#toggleSettings').click();
   }else{
    if((await page.locator('#toggleBar').getAttribute('aria-expanded')==='true')!==open)await page.locator('#toggleBar').click();
    if(open&&await page.locator('#appSettings').count()&&!(await page.locator('#appSettings').getAttribute('open')!==null))await page.locator('#appSettings > summary').click();
   }
  }
  // Measure in a fresh profile, separate from the upgrade tests below.
  const studyURL=base+'?subject=an&question=pdf-0001&view=single';
  const timeChoice=async (p,name)=>{
    const m=await p.evaluate(()=>{
      const first=document.querySelector('#list .choice');
      if(!first||first.disabled)throw Error('No usable first choice');
      const requests=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
        .filter(e=>e.responseEnd<=window.firstChoiceAt);
      return {readyMs:Math.round(window.firstChoiceAt),bytes:requests.reduce((sum,e)=>sum+e.transferSize,0),
        lazy:requests.filter(r=>/\/(?:tutor|discussion|report-ui|activity)[^/]*\.js$/.test(r.name)).length};
    });
    assert(m.readyMs>0);assert.equal(m.lazy,0);
    console.log(name,m);
  };
  function observe(){
    const observer=new MutationObserver(()=>{
      if(document.querySelector('#list .choice:not(:disabled)')){
        window.firstChoiceAt=performance.now();observer.disconnect();
      }
    });
    observer.observe(document,{childList:true,subtree:true});
  }
  phase='new';
  const probe=await browser.newContext({viewport:{width:390,height:844}});
  await probe.addInitScript(observe);
  const sample=await probe.newPage();
  await sample.goto(studyURL);await timeChoice(sample,'fresh');
  await sample.evaluate(()=>navigator.serviceWorker.ready);
  await sample.waitForFunction(()=>navigator.serviceWorker.controller);
  await sample.reload();await timeChoice(sample,'warm');
  await probe.setOffline(true);await sample.reload();await timeChoice(sample,'offline');
  await sample.locator('.choice').first().click();
  await sample.locator('.result').waitFor();
  await sample.locator('.ai-ask-btn').first().click();await sample.locator('#chatPane').waitFor();
  await sample.locator('#chatCloseBtn').click();
  await sample.locator('.report-question').click();await sample.locator('#reportDialog').waitFor();
  await probe.close();phase='old';
  await page.addInitScript(observe);
  await page.goto(studyURL);
  await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>navigator.serviceWorker.controller);
  const saved=await page.evaluate(()=>{
   const values={'dapchigi.progress.v1':JSON.stringify({path:{2:{picked:[1],ok:false,wrongCount:2,attempts:3}}}),'dapchigi.notes.v1':JSON.stringify({path:{2:'업데이트 후 유지'}}),'dapchigi.bookmarks.v1':JSON.stringify({path:{2:true}})};
   for(const [k,v]of Object.entries(values))localStorage.setItem(k,v);return values;
  });
  phase='new';await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update();});
  await page.waitForFunction(()=>navigator.serviceWorker.getRegistration().then(r=>!!r.waiting),{timeout:60000});
  await menu(true);
  await Promise.all([page.waitForEvent('load'),page.locator('#applyUpdate').click()]);
  await page.waitForFunction(version=>DAPCHIGI_OFFLINE.appVersion===version,currentVersion);
  await timeChoice(page,'upgrade');
  for(const [k,v]of Object.entries(saved))assert.equal(await page.evaluate(k=>localStorage.getItem(k),k),v);
  await page.waitForFunction(()=>document.getElementById('updateStatus').textContent.includes('최신 버전입니다'));
  assert.equal(await page.locator('#updateBadge').isVisible(),false);
  await menu(true);assert.equal(await page.locator('#applyUpdate').isVisible(),true);await menu(false);
  phase='same';await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>navigator.serviceWorker.getRegistration().then(r=>!!r.waiting));
  await page.waitForFunction(()=>!document.getElementById('applyUpdate').disabled);
  assert.equal(await page.locator('#updateBadge').isVisible(),false,'same release waiting worker must not advertise an update');
  await menu(true);await page.locator('#applyUpdate').click();
  await page.waitForFunction(()=>!document.getElementById('applyUpdate').disabled);
  assert.match(await page.locator('#updateStatus').textContent(),/최신 버전입니다/);
  assert.equal(await page.locator('#updateBadge').isVisible(),false);
  phase='stale';await page.locator('#applyUpdate').click();
  await page.waitForFunction(()=>document.getElementById('updateStatus').textContent.includes('서버의 버전'));
  assert.equal(await page.locator('#updateBadge').isVisible(),false,'older server/worker cannot become an update or downgrade');
  assert.equal(await page.evaluate(()=>DAPCHIGI_OFFLINE.appVersion),currentVersion);
  await menu(false);
  phase='questions';await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.locator('#updateBadge').waitFor({state:'visible'});
  assert.equal(await page.locator('#updateBadge').innerText(),'문항 업데이트 있음');
  assert.doesNotMatch(await page.locator('#updateStatus').textContent(),/새 버전|최신 버전이 아닙니다/);
  for(const width of [320,390,620,820,960,1024,1365]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no question badge overflow at ${width}`);
   assert.ok((await page.locator('#topbar').boundingBox()).height<70);
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>!document.getElementById('updateBadge').disabled);
  await page.screenshot({path:path.join(root,'work/questions-mobile.png')});
  await Promise.all([page.waitForEvent('load'),page.locator('#updateBadge').click()]);
  await page.waitForFunction(hash=>DAPCHIGI_OFFLINE.version===hash,changed.version);
  await page.locator('#questionNotice').waitFor({state:'visible'});
  assert.equal(await page.locator('#questionNotice').innerText(),'일부 문항 업데이트됨');
  await page.screenshot({path:path.join(root,'work/questions-applied.png')});
  await page.waitForFunction(()=>document.getElementById('updateStatus').textContent.includes('최신 버전입니다'));
  assert.equal(await page.locator('#updateBadge').isVisible(),false);
  for(const [k,v]of Object.entries(saved))assert.equal(await page.evaluate(k=>localStorage.getItem(k),k),v);
  phase='future';await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.locator('#updateBadge').waitFor({state:'visible'});
  assert.equal(await page.locator('#updateBadge').innerText(),'새 버전 있음');
  assert.equal(await page.locator('#questionNotice').isVisible(),false);
  assert.match(await page.locator('#updateStatus').textContent(),/최신 버전이 아닙니다/);
  for(const width of [320,390,820,1365]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no badge overflow at ${width}`);
   assert.ok((await page.locator('#topbar').boundingBox()).height<70,`compact header at ${width}`);
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(root,'work/update-badge-mobile.png')});
  await page.waitForFunction(()=>!document.getElementById('updateBadge').disabled);
  await Promise.all([page.waitForEvent('load'),page.locator('#updateBadge').click()]);
  await page.waitForFunction(version=>DAPCHIGI_OFFLINE.appVersion===version,futureVersion);
  await page.waitForFunction(()=>document.getElementById('updateStatus').textContent.includes('최신 버전입니다'));
  assert.equal(await page.locator('#updateBadge').isVisible(),false);
  for(const [k,v]of Object.entries(saved))assert.equal(await page.evaluate(k=>localStorage.getItem(k),k),v);
  await menu(true);await page.locator('#openOffline').click();await page.selectOption('#offlineSubject','path_cheonan');
  for(const id of ['path_cheonan','path_bucheon']){
    const count=await page.evaluate(id=>SCHSubjects.subjects.find(s=>s.id===id).items.length,id);
    assert.equal(await page.locator('#offlineSubject option[value='+id+']').innerText(),
      offline.subjects[id].title+' ('+count+'문제)');
  }
  await page.locator('#downloadSubject').click();await page.waitForFunction(()=>document.getElementById('downloadStatus').textContent.includes('다운로드 완료'));
  await page.locator('#closeOffline').click();
  await context.setOffline(true);
  const offlinePage=await page.evaluate(async()=>{
   const file=DAPCHIGI.sourceDocuments['path_cheonan1.pdf'].pages[18];const response=await fetch(file);
   return {ok:response.ok,missing:response.headers.has('X-Dapchigi-Offline-Missing'),size:(await response.blob()).size};
  });
  assert.ok(offlinePage.ok&&!offlinePage.missing&&offlinePage.size>1000,'full original page is included in subject offline download');
  const floatingOffline=await page.evaluate(async()=>{
   const response=await fetch('floating-answers.js');return response.ok&&(await response.text()).includes('SCHFloatingAnswers');
  });assert.equal(floatingOffline,true,'floating controls are available in the offline app shell');
  for(const file of ['question-bank.js','admin.html','admin.js','content-core.js','content-client.js','report-ui.js','content.css','study-features.js','study-view.js','runtime-files.js','tutor-api.js','tutor.js','discussion.js','admin-nav.js']){
    assert(await page.evaluate(async file=>(await fetch(file)).ok,file),`${file} is available in the offline app shell`);
  }
  await context.setOffline(false);
  await menu(true);await context.setOffline(true);await page.locator('#applyUpdate').click();
  assert.match(await page.locator('#updateStatus').textContent(),/인터넷 연결/);
  assert.doesNotMatch(await page.locator('#updateStatus').textContent(),/최신 버전입니다/);
  bad=true;await context.setOffline(false);
  await page.waitForFunction(()=>!document.getElementById('applyUpdate').disabled);
  await page.locator('#applyUpdate').click();
  await page.waitForFunction(()=>document.getElementById('updateStatus').textContent.includes('실패'));
  assert.equal(await page.locator('#applyUpdate').isEnabled(),true);
  bad=false;await page.locator('#applyUpdate').click();
  await page.waitForFunction(()=>document.getElementById('updateStatus').textContent.includes('최신 버전입니다'));
  assert.deepEqual(errors,[]);
  console.log('PWA passed: previous release -> current release -> next release, outdated-only badge, one-click apply, progress/notes/bookmarks preserved, mobile header, offline and network error recovery.');
 } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
