const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{const browser=await chromium.launch({headless:true,channel:'chrome'});try{
 const contexts=[],errors=[];
 async function setup(seed){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',colorScheme:'dark'});contexts.push(context);
  await context.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};'}));
  await context.route('**/cloud-sync.js',r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(root,'cloud-sync.js'),'utf8').replace("auth.languageCode = 'ko';","auth.languageCode = 'ko';auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',8080);")}));
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  if(seed)await p.addInitScript(()=>{
    if(localStorage.getItem('lm-test-seeded'))return;localStorage.setItem('lm-test-seeded','1');
    localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'lm3',view:'single',year:'',grade:'',filter:'all',pos:{lm3:'pdf-0001'}}));
    const notes={},progress={},highlights={},canvases={};
    for(const [sid,color,ok] of [['lm2','yellow',false],['lm3','green',true],['lm4','pink',false]]){
      notes[sid]={'pdf-0001':sid+' 메모'};progress[sid]={'pdf-0001':{picked:[1],ok,attempts:1,wrongCount:ok?0:1}};
      highlights[sid]={'pdf-0001':[{zone:'stem',start:0,end:5,color}]};canvases[sid]={sid,html:'<p>'+sid+' 기존 캔버스</p>'};
    }
    localStorage.setItem('dapchigi.notes.v1',JSON.stringify(notes));localStorage.setItem('dapchigi.progress.v1',JSON.stringify(progress));localStorage.setItem('dapchigi.highlights.v1',JSON.stringify(highlights));localStorage.setItem('dapchigi.canvas.fallback.v1',JSON.stringify(canvases));
  });
  await p.goto(base);await p.locator('.card').first().waitFor();return p;
 }
 // Read expected IDs from the standard bank, including split and newly added questions.
 const parts=['lm2','lm3','lm4'];
 const raw=JSON.parse(fs.readFileSync(path.join(root,'question-bank.js'),'utf8').replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
 const rows=raw.subjects.filter(s=>parts.includes(s.id)).flatMap(s=>s.items);
 const count=rows.length;
 const a=await setup(true);
 assert.equal(await a.locator('#subject option[value=lm]').count(),1);assert.equal(await a.locator('#subject option[value=lm2],#subject option[value=lm3],#subject option[value=lm4]').count(),0);
 assert.equal(await a.locator('.card').getAttribute('data-sid'),'lm3');assert.equal(await a.locator('.no').innerText(),'122번');assert.match(await a.locator('#stats').innerText(),new RegExp('3/'+count+'\\b'));
 assert.equal(await a.locator('.stem-zone mark').getAttribute('class'),'hl hl-green');await a.locator('.memo-btn').click();assert.match(await a.locator('.memo-box textarea').inputValue(),/lm3/);await a.locator('.memo-btn').click();
 await a.locator('#toggleBar').click();
 for(const sid of parts){
  const grade=sid.slice(-1);
  const expected=rows.filter(q=>require('../filters.js').matchesYear(q,'','since',grade,q.sid.slice(-1))).length;
  await a.selectOption('#grade',grade);assert.equal(await a.locator('#total').innerText(),String(expected));assert.equal(await a.locator('.card').getAttribute('data-sid'),sid);
 }
 await a.selectOption('#grade','');await a.locator('[data-view=list]').click();
 assert.deepEqual((await a.locator('#list .card').evaluateAll(cards=>cards.map(c=>c.dataset.sid+'~'+c.dataset.no))).sort(),
   rows.map(q=>q.sid+'~'+q.no).sort());
 assert.equal(await a.locator('#qlm2-pdf-0001').count(),1);assert.equal(await a.locator('#qlm3-pdf-0001').count(),1);assert.equal(await a.locator('#qlm4-pdf-0001').count(),1);
 assert(await a.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(n=>n.id);return ids.length===new Set(ids).size;}));
 for(const [sid,color] of [['lm2','yellow'],['lm3','green'],['lm4','pink']]){
  const card=a.locator(`#q${sid}-pdf-0001`);assert.equal(await card.locator('.stem-zone mark').getAttribute('class'),`hl hl-${color}`);
  await card.locator('.memo-btn').click();await card.locator('textarea[name=questionMemo]').fill(sid+' 수정 메모');await card.locator('textarea[name=questionMemo]').blur();
 }
 const notes=await a.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')));for(const sid of ['lm2','lm3','lm4'])assert.equal(notes[sid]['pdf-0001'],sid+' 수정 메모');assert.equal(notes.lm,undefined);
 await a.locator('[data-collection=wrong]').click();await a.selectOption('#reviewSubject','lm');assert.equal(await a.locator('#total').innerText(),'2');assert.equal(await a.locator('#reviewSubject option[value=lm]').count(),1);
 await a.goto(base+'?subject=lm4&question=pdf-0001');await a.locator('.card[data-sid=lm4]').waitFor();assert.equal(await a.locator('.no').innerText(),'214번');assert.match(a.url(),/subject=lm&question=lm4-pdf-0001/);
 await a.locator('.report-question').click();assert.match(await a.locator('#reportQuestion').innerText(),/^214번/);await a.locator('#reportClose').click();
 await a.locator('#toggleSettings').click();await a.locator('#openOffline').click();assert.equal(await a.locator('#offlineSubject').inputValue(),'lm');assert.equal(await a.locator('#offlineSubject option[value=lm2],#offlineSubject option[value=lm3],#offlineSubject option[value=lm4]').count(),0);assert.match(await a.locator('#offlineSubject option[value=lm]').innerText(),new RegExp(String(count)));await a.locator('#closeOffline').click();
 await a.locator('#openCanvas').click();await a.waitForFunction(()=>document.querySelector('#canvasEditor').textContent.includes('기존 캔버스'));for(const sid of ['lm2','lm3','lm4'])assert.match(await a.locator('#canvasEditor').innerText(),new RegExp(sid+' 기존 캔버스'));await a.locator('#closeCanvas').click();await a.locator('#closeSettings').click();
 await a.goto(base+'?subject=lm');await a.locator('#toggleBar').click();await a.locator('#filters [data-filter=all]').click();await a.selectOption('#grade','3');
 const email=`lm-${Date.now()}@example.test`,password='Local-tests-only-123!';await a.evaluate(({email,password})=>firebase.auth().createUserWithEmailAndPassword(email,password),{email,password});await a.waitForFunction(()=>SCHContent.state.user);
 await a.locator('#jump').fill('2');await a.locator('#jump').press('Tab');await a.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('모든 변경'));
 const b=await setup(false);await b.evaluate(({email,password})=>firebase.auth().signInWithEmailAndPassword(email,password),{email,password});
 await b.waitForFunction(()=>document.querySelector('#subject').value==='lm'&&document.querySelector('#grade').value==='3'&&document.querySelector('.card')?.dataset.no==='pdf-0002');
 assert.equal(await b.locator('.card').getAttribute('data-sid'),'lm3');assert.equal(await b.locator('.no').innerText(),'123번');
 await b.reload();await b.locator('.card[data-sid=lm3][data-no=pdf-0002]').waitFor();assert.equal(await b.locator('#grade').inputValue(),'3');
 const offline=await b.evaluate(()=>DAPCHIGI_OFFLINE.subjects.lm);assert.equal(offline.count,count);assert.equal(offline.files.length,new Set(offline.files).size);
 assert(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
 await b.screenshot({path:path.resolve(root,'../../work/content-review/lm-mobile.png'),fullPage:false});
 console.log('Grouped subject passed: source IDs, grade counts, legacy links/cursors, isolated progress/notes/highlights, unique list cards, combined wrong review/download, old canvases, two-device preferences and reload.');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
