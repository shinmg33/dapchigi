const {chromium}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
global.window={};require('../data.js');
const data=window.DAPCHIGI,chosen={ns:['54','242','239-2'],pedi:['67'],em:['543','294'],derm:['329']};
const fixture={...data,subjects:data.subjects.filter(s=>chosen[s.id]).map(s=>({...s,items:s.items.filter(i=>chosen[s.id].includes(String(i.no)))}))};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  for(const scheme of ['light','dark']){
   const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:scheme,reducedMotion:'reduce',serviceWorkers:'block'});
   await context.route('**/question-bank.js',route=>route.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI = '+JSON.stringify(fixture)+';'}));
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const dock=page.locator('#floatingAnswers'),nums=page.locator('#floatingNumbers');
   const record=(sid,no)=>page.evaluate(({sid,no})=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')||'{}')[sid]?.[no]||null,{sid,no});
   async function open(sid,no,view='single'){
    await page.goto(`${base}?subject=${sid}${view==='single'?'&question='+no:''}&view=${view}`);await page.evaluate(()=>document.fonts.ready);
    await page.locator(`#q${no}`).waitFor();
   }
   async function shown(){await dock.waitFor({state:'visible'});}
   async function hidden(){await dock.waitFor({state:'hidden'});}
   await open('ns','242');await shown();
   assert.equal(await page.locator('#floatingEnabled').isChecked(),true);
   assert.equal(await nums.locator('[data-answer]').count(),5);
   assert.deepEqual(await nums.locator('.floating-copy').allTextContents(),fixture.subjects.find(s=>s.id==='ns').items.find(q=>q.no==='242').choices,'compact dock includes the actual choice text');
   assert.equal(await page.locator('#floatingSubmit').isDisabled(),true);
   const before=await page.evaluate(()=>scrollY);
   await nums.locator('[data-answer="3"]').click();
   assert.equal(await record('ns','242'),null,'number selection must not grade');
   assert.equal(await page.locator('#q242 .choice.selected').count(),1);
   await page.locator('#floatingExpand').click();assert.equal(await page.locator('#floatingChoices').isVisible(),true);
   assert.equal(await page.locator('#floatingChoices [data-answer]').nth(2).getAttribute('aria-pressed'),'true');
   assert.ok(await page.locator('#floatingChoices').evaluate(n=>n.scrollTop>0),'open at the selected full choice');
   assert.equal(await page.evaluate(()=>scrollY),before,'reading position stays when expanding');
   await page.screenshot({path:path.resolve(`work/floating-expanded-${scheme}.png`),fullPage:false});
   await page.keyboard.press('Escape');assert.equal(await page.locator('#floatingChoices').isVisible(),false);
   await nums.locator('[data-answer="2"]').focus();await page.keyboard.press('Space');
   assert.equal(await record('ns','242'),null);assert.equal(await page.locator('#q242 .explain').count(),0,'Space cannot accidentally reveal answers');
   await nums.locator('[data-answer="3"]').click();
   await page.screenshot({path:path.resolve(`work/floating-compact-${scheme}.png`),fullPage:false});
   await page.locator('#floatingSubmit').click();
   assert.equal((await record('ns','242')).ok,true);
   await page.waitForFunction(()=>!document.getElementById('floatingAnswers').hidden&&document.getElementById('floatingAnswers').dataset.mode==='review');
   assert.equal(await page.locator('#floatingSubmit').isVisible(),false);
   assert.ok((await page.locator('#q242 .result').boundingBox()).y>=0,'result is brought into view');
   await page.locator('#q242 .actions button').filter({hasText:'다시 풀기'}).click();
   await page.locator('#q242').evaluate(n=>n.scrollIntoView({block:'start'}));await shown();
   assert.equal(await nums.locator('[aria-pressed="true"]').count(),0,'retry clears draft and hides old answer');
   const cdp=await context.newCDPSession(page);
   await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});await hidden();
   await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});await shown();
   await page.locator('#q242 .memo-btn').click();await page.locator('#q242 .memo-box textarea').fill('플로팅 입력 중 숨김 확인');
   await page.locator('#q242').evaluate(n=>n.scrollIntoView({block:'start'}));await hidden();
   await page.locator('#toggleBar').click();await hidden();await page.locator('#toggleSettings').click();
   await page.locator('#openCanvas').click();await page.locator('#canvasModal').waitFor({state:'visible'});await hidden();
   await page.keyboard.press('Escape');await page.locator('#canvasModal').waitFor({state:'hidden'});
   await page.waitForFunction(()=>!document.getElementById('topbar').inert);
   if(!await page.locator('#appSettings').isVisible())await page.locator('#toggleSettings').click();
   await page.locator('#floatingEnabled').uncheck();await page.locator('#closeSettings').click();await hidden();
   await page.reload();await hidden();assert.equal(await page.locator('#floatingEnabled').isChecked(),false);
   assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.preferences.v1')).app.floatingAnswers),false);
   await page.locator('#toggleBar').click();await page.locator('#toggleSettings').click();
   await page.locator('#floatingEnabled').check();await page.locator('#closeSettings').click();
   await open('em','543');await shown();
   await nums.locator('[data-answer="4"]').click();assert.equal(await page.locator('#floatingSubmit').isDisabled(),true);
   await page.locator('#floatingExpand').click();await page.locator('#floatingChoices [data-answer="5"]').click();
   assert.equal(await page.locator('#q543 .choice.selected').count(),2);assert.equal(await record('em','543'),null);
   await page.locator('#floatingSubmit').click();assert.equal((await record('em','543')).ok,true);
   await open('ns','239-2');await shown();await nums.locator('[data-answer="1"]').click();
   assert.equal(await page.locator('#floatingSubmit').innerText(),'해설 확인');await page.locator('#floatingSubmit').click();
   assert.equal(await record('ns','239-2'),null,'unknown key never creates an automatic grade');
   await page.waitForFunction(()=>!document.getElementById('floatingAnswers').hidden&&document.getElementById('floatingAnswers').dataset.mode==='review');
   await open('pedi','67');await page.locator('#q67 > .choices').evaluate(n=>n.scrollIntoView({block:'center'}));await hidden();
   await open('derm','329');await shown();assert.equal(await nums.locator('[data-answer]').count(),10);
   await page.setViewportSize({width:320,height:568});await open('em','294');await shown();
   assert.equal(await nums.locator('[data-answer]').count(),13);
   const shortY=await page.evaluate(()=>scrollY);
   await nums.locator('[data-answer="13"]').scrollIntoViewIfNeeded();
   assert.ok((await nums.locator('[data-answer="13"]').boundingBox()).y<568);
   assert.equal(await page.evaluate(()=>scrollY),shortY,'many choices scroll inside the dock');
   assert.ok((await dock.boundingBox()).height<568*.5,'compact dock leaves the question visible');
   for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});await open('ns','54');await shown();
    const box=await dock.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);assert.ok(box.y+box.height<=845);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.ok((await nums.locator('button').first().boundingBox()).height>=44);
   }
   await page.setViewportSize({width:390,height:844});
   await open('ns','54','list');await page.locator('#q242').evaluate(n=>n.scrollIntoView({block:'start'}));
   // 242 was graded earlier: the dock must not fall through and target another card.
   await hidden();
   await page.locator('#q54').evaluate(n=>n.scrollIntoView({block:'start'}));await shown();
   assert.equal(await dock.getAttribute('data-question'),'ns:54');
   await nums.locator('[data-answer="3"]').click();await page.locator('#floatingSubmit').click();
   assert.equal((await record('ns','54')).ok,true);assert.equal((await record('ns','242')).attempts,1);
   assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Floating answers passed: real long/short/single/multiple/unknown/ten-choice questions, draft/submit, retry, setting reload, list target, keyboard, reading position and responsive light/dark layouts.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
