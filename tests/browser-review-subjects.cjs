const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
global.window={};require('../data.js');
const subjects=window.DAPCHIGI.subjects;
const get=sid=>subjects.find(s=>s.id===sid);
const a=get('pedi').items.find(i=>i.answer.length===1&&i.choices.length>1);
const b=get('em').items.find(i=>String(i.no)===String(a.no)&&i.answer.length===1);
assert.ok(b);
const progress={pedi:{[a.no]:{ok:false,picked:[],wrongCount:2,attempts:2}},em:{[b.no]:{ok:false,picked:[],wrongCount:1,attempts:1}}};
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  for(const scheme of ['light','dark']){
   const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:scheme,serviceWorkers:'block'});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(progress=>{
    if(localStorage.getItem('review-subject-seed'))return;localStorage.setItem('review-subject-seed','1');
    localStorage.setItem('dapchigi.progress.v1',JSON.stringify(progress));
    localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({view:'single',reveal:true,subject:'pedi',controlsVersion:2,collapsed:false}));
   },progress);
   await page.goto(base);await page.locator('[data-collection="wrong"]').click();
   assert.equal(await page.locator('#reviewSubject').inputValue(),'');
   assert.match(await page.locator('#reviewSubject option[value=""]').innerText(),/2문제/);
   await page.locator('#closeControls').click();
   await page.selectOption('#reviewSubject','em');
   assert.equal(await page.locator('#total').innerText(),'1');assert.equal(await page.locator('#subject').inputValue(),'em');
   assert.match(await page.locator('#activeSubjPill').innerText(),/응급/);
   assert.equal(await page.locator('.result,.choice.correct,.choice.wrong,.answer-line').count(),0);
   const prefs=await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.preferences.v1')).app);
   assert.equal(prefs.subject,'em');assert.equal(prefs.filter,'wrong');assert.equal(prefs.scopeAll,false);
   await page.reload();assert.equal(await page.locator('#reviewSubject').inputValue(),'em');
   await page.locator('.dismiss-wrong-btn').click();
   const records=await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')));
   assert.equal(records.em[b.no].excludeWrong,true);assert.notEqual(records.pedi[a.no].excludeWrong,true);
   assert.match(await page.locator('#reviewSubject option[value="em"]').innerText(),/0문제/);
   await page.selectOption('#reviewSubject','pedi');
   assert.match(await page.locator('#activeSubjPill').innerText(),/소아/);
   await page.selectOption('#reviewSubject','em');assert.equal(await page.locator('.card').count(),0);
   assert.match(await page.locator('#empty').innerText(),/오답이 없습니다/);
   await page.selectOption('#reviewSubject','');assert.equal(await page.locator('#total').innerText(),'1');
   await page.locator('#toggleBar').click();await page.locator('[data-collection="twice"]').click();await page.locator('#closeControls').click();
   assert.match(await page.locator('#reviewSubjectField').innerText(),/2회 이상/);
   await page.selectOption('#reviewSubject','pedi');
   assert.equal(await page.locator('#total').innerText(),'1');assert.equal(await page.locator('.answer-line').count(),0);
   await page.locator('.choice').nth(a.answer[0]-1).click();
   assert.match(await page.locator('#reviewSubject option[value="pedi"]').innerText(),/1문제/,'twice-wrong remains after a correct answer');
   await page.locator('#toggleBar').click();await page.locator('[data-collection="wrong"]').click();await page.locator('#closeControls').click();
   assert.match(await page.locator('#reviewSubject option[value=""]').innerText(),/0문제/);
   await page.selectOption('#reviewSubject','lm3');
   for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${scheme} ${width}px overflow`);
    assert.ok((await page.locator('#reviewSubject').boundingBox()).height>=44);
   }
   await page.setViewportSize({width:390,height:844});
   await page.locator('#toggleBar').click();await page.locator('[data-collection="twice"]').click();await page.locator('#closeControls').click();
   await page.selectOption('#reviewSubject','pedi');await page.evaluate(()=>document.fonts.ready);
   await page.screenshot({path:path.resolve(`work/review-subjects-${scheme}.png`),fullPage:true});
   assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Review subject selector passed: scoped counts, same-number identity, blind retry, exclusions, empty subjects, twice-wrong, stored sync fields, reload and both responsive themes.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
