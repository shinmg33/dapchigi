const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true});const errors=[];
 try{
 const p=await browser.newPage({viewport:{width:390,height:845},hasTouch:true,colorScheme:'dark',serviceWorkers:'block'});
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5500);
 const capture=async name=>process.env.SCH_CAPTURE&&p.screenshot({path:path.join(process.env.SCH_CAPTURE,name+'.png')});
 const text=sel=>p.locator(sel).first().innerText();
 await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
 await p.addInitScript(()=>{
  if(localStorage.getItem('seeded'))return;
  localStorage.setItem('seeded','1');
  const miss={ok:false,picked:[1],wrongCount:1};
  const set=(name,v)=>localStorage.setItem('dapchigi.'+name+'.v1',JSON.stringify(v));
  set('progress',{pedi:{1:miss,4:miss},em:{1:miss,2:{...miss,excludeWrong:true},3:{...miss,wrongCount:3},4:{...miss,ok:true,wrongCount:2}},ob:{2:miss}});
  set('notes',{em:{3:'나만의복습단어'}});
  set('bookmarks',{pedi:{4:true}});
  set('prefs',{subject:'em',view:'single',year:'2025',yearMode:'exact',reveal:true});
 });
 await p.goto(base);
 await p.locator('#openAccount').tap();
 assert.equal(await text('#accountWrong'),'5');
 assert.equal(await text('#accountSolved'),'7');
 await p.selectOption('#progressYear','2023');
 assert.equal(await text('#accountWrong'),'4');
 assert.equal(await text('#accountSolved'),'6');
 assert.equal(await p.inputValue('#year'),'2025');
 assert.equal(await p.inputValue('#yearMode'),'exact');
 const expected=await p.evaluate(()=>{
   const all=DAPCHIGI.subjects.flatMap(s=>s.items);
   const rows=all.filter(q=>[q,...q.otherPapers||[],...q.examTags||[]].some(t=>t.year>=2023));
   // The account meter counts a repeated occupational exam once.
   const same=SCHContentCore.occupationalIndex(all);
   return new Set(rows.map(q=>same.get(q)||q)).size;
 });
 assert.equal(await p.locator('#accountProgress').evaluate(n=>n.max),expected);
 await p.locator('#progressDetails summary').click();
 assert.equal(await p.locator('#subjectMeters li').count(),await p.locator('#subject option').count());
 assert.equal(await p.locator('#subjectMeters progress').evaluateAll(es=>es.reduce((a,e)=>a+e.value,0)),6);
 await capture('account-206');
 await p.locator('#accountWrong').tap();
 await p.locator('#notebook[open]').waitFor();
 assert.equal(await p.inputValue('#notebookYear'),'2023');
 assert.equal(await p.locator('.notebook-question').count(),4);
 assert.equal(await text('[data-shelf=twice] b'),'2');
 assert.equal(await text('[data-shelf=saved] b'),'2');
 assert.equal(await text('[data-shelf=ink] b'),'0');
 await capture('notebook-mobile');
 for(const width of [320,360,430,768,1280]){
  await p.setViewportSize({width,height:850});
  assert(await p.locator('#notebook').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'width '+width);
 }
 await p.emulateMedia({colorScheme:'light'});await p.waitForTimeout(280);await capture('notebook-pc');
 await p.locator('[data-shelf=twice]').click();
 assert.equal(await p.locator('.notebook-question').count(),2);
 await p.locator('[data-shelf=saved]').click();
 await p.fill('#notebookSearch','나만의복습단어');
 assert.equal(await p.locator('.notebook-question').count(),1);
 await p.locator('#notebookReset').click();
 await p.locator('[data-shelf=ink]').click();assert(await p.locator('#notebookEmpty').isVisible());
 await p.locator('#notebookBack').click();await p.locator('#accountDialog[open]').waitFor();
 assert.equal(await p.inputValue('#year'),'2025');
 await p.locator('#openNotebook').click();
 await p.selectOption('#notebookSubject','em');
 assert.equal(await p.locator('.notebook-question').count(),2);
 await p.locator('.notebook-question').last().click();
 await p.locator('.card[data-sid=em][data-no="3"]').waitFor();
 assert.equal(await p.locator('.result,.choice.correct,.answer-line').count(),0);
 assert.equal(await text('#total'),'2');assert.equal(await p.inputValue('#jump'),'2');
 await p.goBack();await p.locator('#notebook[open]').waitFor();
 assert.equal(await p.inputValue('#notebookSubject'),'em');
 await p.locator('#notebookStart').click();assert.equal(await p.inputValue('#jump'),'1');
 await p.locator('#backToNotebook').click();
 await p.locator('#notebookBack').click();await p.locator('#notebook').waitFor({state:'hidden'});
 await p.reload();await p.locator('#openAccount').click();assert.equal(await p.inputValue('#progressYear'),'2023');
 await p.selectOption('#progressYear','');assert.equal(await text('#accountSolved'),'7');
 await p.locator('#closeAccount').click();
 // Check that previously saved strokes, including notes in the removed pad,
 // still coincide with the matching question/answer lines after trimming.
 await p.evaluate(async()=>{
  const q={sid:'ob',no:'2'};
  const layout={parts:[{text:'문제',y:50},{text:'해설',y:418}],notes:100,split:376,answerNotes:500,height:820,revision:0};
  const strokes=[65,164,432,557].map(y=>({c:'#123456',p:[[30,y],[70,y]],w:4}));
  await SCHInkStore.read(q);await SCHInkStore.save(q,JSON.stringify({layout,strokes}));
 });
 if(await p.locator('#studyControls').isHidden())await p.locator('#toggleBar').click();
 await p.locator('#menuNotebook').click();await p.locator('[data-shelf=ink]').click();
 await p.locator('.notebook-ink').click();await p.locator('#inkPaper svg').waitFor();
 const h=await p.locator('#inkPaper svg').evaluate(s=>s.viewBox.baseVal.height);
 assert.equal(h,369);
 assert.deepEqual(await p.locator('#inkPaper path').evaluateAll(es=>es.map(e=>e.getPointAtLength(0).y)),[65,164,232,357]);
 await p.locator('#inkDone').click();assert(await p.locator('#notebook').isVisible());
 assert.deepEqual(errors,[]);
 console.log('Account year, scoped stats, four shelves, search, wrong review, back navigation, handwriting preservation and five widths passed.');
 }catch(e){console.error(errors);if(process.env.SCH_CAPTURE)await browser.contexts()[0].pages()[0].screenshot({path:path.join(process.env.SCH_CAPTURE,'notebook-error.png')});throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
