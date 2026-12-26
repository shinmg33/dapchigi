// Review references use real source questions; no access to the user's profile.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
global.window={};require('../data.js');
const data=window.DAPCHIGI,chosen={ns:['54','242','239-2'],pedi:['67','632'],em:['294','543']};
const fixture={...data,subjects:data.subjects.filter(s=>chosen[s.id]).map(s=>({...s,items:s.items.filter(i=>chosen[s.id].includes(String(i.no)))}))};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  for(const scheme of ['light','dark']){
   const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:scheme,reducedMotion:'reduce',serviceWorkers:'block'});
   await context.route('**/question-bank.js',route=>route.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI = '+JSON.stringify(fixture)+';'}));
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const dock=page.locator('#floatingAnswers'),full=page.locator('#floatingChoices');
   const progress=()=>page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1'));
   async function open(sid,no){await page.goto(`${base}?subject=${sid}&question=${no}`);await page.evaluate(()=>document.fonts.ready);}
   async function review(no){
    await page.locator(`#q${no} > .explain`).evaluate(n=>n.scrollIntoView({block:'start'}));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.waitForFunction(()=>!document.querySelector('#floatingAnswers').hidden&&document.querySelector('#floatingAnswers').dataset.mode==='review');
   }
   async function inViewport(){
    const rect=await dock.boundingBox(),size=page.viewportSize();
    assert.ok(rect.x>=0&&rect.x+rect.width<=size.width+1&&rect.y>=0&&rect.y+rect.height<=size.height+1,JSON.stringify({rect,size}));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   }
   await open('ns','54');
   // Wrong attempt: references expose both the actual choice text and result.
   await page.locator('#q54 > .choices .choice').nth(1).click();await review('54');
   assert.equal(await dock.getAttribute('data-placement'),'side');
   assert.equal(await full.isVisible(),true,'desktop shows full choices without another click');
   assert.deepEqual(await full.locator('.floating-copy').allTextContents(),fixture.subjects.find(s=>s.id==='ns').items.find(q=>q.no==='54').choices);
   assert.match(await full.locator('[data-answer="3"]').innerText(),/정답/);
   assert.match(await full.locator('[data-answer="2"]').innerText(),/내 선택 · 오답/);
   assert.equal(await full.locator('[data-answer]:disabled').count(),5);
   assert.equal(await page.locator('#floatingSubmit').isVisible(),false);
   const saved=await progress(),y=await page.evaluate(()=>scrollY);
   const explanation=await page.locator('#q54 > .explain').boundingBox(),box=await dock.boundingBox();
   assert.ok(box.x>=explanation.x+explanation.width+12,'sidebar does not cover explanation');
   await full.locator('[data-answer="5"]').scrollIntoViewIfNeeded();
   assert.equal(await page.evaluate(()=>scrollY),y,'long reference scroll stays inside sidebar');
   await full.focus();await page.keyboard.press('Home');await page.keyboard.press('End');
   assert.equal(await progress(),saved,'keyboard scrolling cannot submit a new answer');
   await inViewport();await page.screenshot({path:path.resolve(`work/floating-review-desktop-${scheme}.png`)});
   await page.locator('#floatingExpand').click();await page.locator('#floatingExpand').click();
   assert.equal(await progress(),saved,'review controls cannot change grading');
   // Main choices visible again: reference disappears. Returning restores it.
   await page.locator('#q54 > .choices').evaluate(n=>n.scrollIntoView({block:'start'}));
   await dock.waitFor({state:'hidden'});await review('54');
   // Laptop/tablet/phone, short landscape, short window, high resolution.
   for(const [width,height] of [[1200,700],[1366,768],[1920,1080],[1024,768],[768,1024],[390,844],[320,568],[844,390]]){
    await page.setViewportSize({width,height});await review('54');await inViewport();
    assert.equal(await dock.getAttribute('data-placement'),width>=1200?'side':'bottom');
    if(width>=1200){
     const text=await page.locator('#q54 > .explain').boundingBox(),r=await dock.boundingBox();assert.ok(r.x>=text.x+text.width+12);
    }else{
     assert.ok((await dock.boundingBox()).height<height*.55,'compact reference leaves explanation readable');
    }
   }
   await page.setViewportSize({width:390,height:844});await review('54');
   await page.locator('#floatingExpand').click();
   await page.screenshot({path:path.resolve(`work/floating-review-mobile-${scheme}.png`)});
   await page.keyboard.press('Escape');assert.equal(await full.isVisible(),false);
   // Bottom padding lets the final explanation line clear the floating panel.
   await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
   const end=await page.locator('#q54 > .explain').boundingBox(),mobile=await dock.boundingBox();
   if(mobile)assert.ok(end.y+end.height<=mobile.y,'last explanation line is not hidden behind the dock');
   // Reattempt resets reference mode and must not leak the previous answer.
   await page.getByRole('button',{name:'다시 풀기',exact:true}).click();
   await page.locator('#q54').evaluate(n=>n.scrollIntoView({block:'start'}));
   await page.waitForFunction(()=>!document.querySelector('#floatingAnswers').hidden&&document.querySelector('#floatingAnswers').dataset.mode==='answer');
   assert.equal(await dock.locator('.is-correct,.is-wrong').count(),0);
   assert.equal(await dock.locator('[data-answer]:disabled').count(),0);
   assert.equal(await dock.locator('[aria-pressed="true"]').count(),0);
   // Unattempted short question: showing an explanation must not invent a pick.
   await page.setViewportSize({width:1440,height:900});await open('pedi','67');
   await page.getByRole('button',{name:'해설 보기',exact:true}).click();await review('67');
   assert.match(await page.locator('#floatingSelection').innerText(),/선택 기록 없음/);
   assert.equal(await dock.locator('[aria-pressed="true"]').count(),0);
   await page.locator('#q67 > .choices').evaluate(n=>n.scrollIntoView({block:'center'}));await dock.waitFor({state:'hidden'});
   // Unknown key and self-check: no invented correct/wrong choice.
   await open('ns','239-2');await page.getByRole('button',{name:'해설 보기',exact:true}).click();await review('239-2');
   assert.equal(await dock.locator('.is-correct,.is-wrong').count(),0);
   assert.match(await page.locator('#floatingSelection').innerText(),/원문 해설로 답 확인/);
   // Multiple correct choices are all marked, without changing the record.
   await open('em','294');await page.getByRole('button',{name:'해설 보기',exact:true}).click();await review('294');
   assert.equal(await full.locator('.is-correct').count(),2);
   assert.equal(await full.locator('[data-answer]').count(),13);
   // Picture choices remain zoomable in read-only review mode.
   await open('pedi','632');await page.locator('.choices .choice').nth(1).click();await review('632');
   assert.equal(await full.locator('.choice-media').count(),5);
   const pictureSaved=await progress();await full.locator('.floating-zoom').nth(1).click();
   await page.locator('#lightbox img').evaluate(img=>img.decode());await dock.waitFor({state:'hidden'});
   await page.keyboard.press('Escape');await dock.waitFor({state:'visible'});assert.equal(await progress(),pictureSaved);
   // The existing setting applies to both modes and survives reload.
   await page.locator('#toggleSettings').click();await dock.waitFor({state:'hidden'});
   await page.locator('#floatingEnabled').uncheck();await page.locator('#closeSettings').click();
   await page.reload();await page.locator('.explain').evaluate(n=>n.scrollIntoView({block:'start'}));await dock.waitFor({state:'hidden'});
   await page.locator('#toggleSettings').click();await page.locator('#floatingEnabled').check();await page.locator('#closeSettings').click();
   // List view uses the card actually being read; old result cannot bleed into another question.
   await page.goto(`${base}?subject=ns&view=list`);await review('54');
   assert.equal(await dock.getAttribute('data-question'),'ns:54');
   await page.locator('#q242').evaluate(n=>n.scrollIntoView({block:'start'}));
   await page.waitForFunction(()=>document.querySelector('#floatingAnswers').hidden||document.querySelector('#floatingAnswers').dataset.question==='ns:242');
   if(await dock.isVisible())assert.equal(await dock.locator('.is-correct,.is-wrong').count(),0);
   await page.locator('#toggleBar').click();await page.locator('[data-collection="wrong"]').click();
   await page.locator('#closeControls').click();await page.locator('#q54').evaluate(n=>n.scrollIntoView({block:'start'}));
   assert.equal(await page.locator('#q54 .explain').count(),0,'wrong collection is a blind retry');
   await page.setViewportSize({width:390,height:844});
   await page.waitForFunction(()=>!document.querySelector('#floatingAnswers').hidden&&document.querySelector('#floatingAnswers').dataset.mode==='answer');
   assert.equal(await dock.locator('.is-correct,.is-wrong,[aria-pressed="true"]').count(),0,'wrong collection does not leak the old key or pick');
   assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Floating review passed: desktop beside explanation, mobile bounded reference, scroll transitions, full text, correct/wrong/unknown/multiple/picture choices, immutable progress, retry, setting, list target, light/dark and eight viewport sizes.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
