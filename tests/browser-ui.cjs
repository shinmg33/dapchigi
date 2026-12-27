const {chromium}=require('playwright');const assert=require('node:assert/strict');const path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const errors=[];
  for(const scheme of ['light','dark']){
   const page=await browser.newPage({viewport:{width:390,height:844},colorScheme:scheme,reducedMotion:'reduce',serviceWorkers:'block'});
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'?subject=eye&question=pdf-0035');await page.evaluate(()=>document.fonts.ready);
   assert.match(await page.title(),/SCH library/);
   assert.equal(await page.evaluate(()=>document.fonts.check('16px "SCH Pretendard"')),true);
   assert.equal(await page.locator('#studyControls').isVisible(),false);
   for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${scheme} question ${width}`);
    assert.ok((await page.locator('#topbar').boundingBox()).height<70);
    for(const control of ['#toggleBar','#toggleSettings','#prev','#next','.choice'])assert.ok((await page.locator(control).first().boundingBox()).height>=44);
    await page.locator('#toggleBar').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${scheme} menu ${width}`);
    assert.equal(await page.locator('#applyUpdate').isVisible(),false);
    assert.equal(await page.locator('#appSettings').isVisible(),false);
    await page.locator('#toggleSettings').click();assert.equal(await page.locator('#applyUpdate').isVisible(),true);
    assert.equal(await page.locator('#studyControls').isVisible(),false,'settings never extend the study panel');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${scheme} settings ${width}`);
    await page.screenshot({path:path.resolve(`work/settings-${scheme}-${width}.png`),fullPage:true});
    await page.locator('#toggleBar').click();assert.equal(await page.locator('#appSettings').isVisible(),false);
    assert.equal(await page.locator('#subject').isVisible(),true);
    await page.locator('#closeControls').click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'toggleBar');
   }
   await page.setViewportSize({width:390,height:844});
   await page.locator('#toggleSettings').click();
   await page.locator('#openCanvas').click();await page.locator('#canvasEditor').fill('키보드와 캔버스 확인');
   assert.equal(await page.locator('#topbar').evaluate(n=>n.inert),true);
   await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.getElementById('topbar').inert);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'openCanvas');
   assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).overflow),'hidden');
   await page.locator('#closeSettings').click();
   assert.equal(await page.evaluate(()=>document.activeElement.id),'toggleSettings');
   await page.locator('#toggleSettings').click();await page.locator('#floatingEnabled').focus();await page.keyboard.press('Escape');
   assert.equal(await page.locator('#appSettings').isVisible(),false);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'toggleSettings');
   await page.locator('#toggleSettings').click();await page.reload();
   assert.equal(await page.locator('#appSettings').isVisible(),false,'settings stay closed on reload');
   assert.equal(await page.locator('#studyControls').isVisible(),false);
   await page.locator('.source-pages > summary').first().click();
   await page.locator('.source-clip img').first().waitFor();await page.waitForFunction(()=>document.querySelector('.source-clip img').naturalWidth>0);
   await page.locator('.source-clip').first().focus();await page.keyboard.press('Enter');
   assert.equal(await page.locator('#lightbox').isVisible(),true);await page.keyboard.press('Escape');
   await page.waitForFunction(()=>!document.getElementById('topbar').inert);
   assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).overflow),'hidden');
   await page.locator('.source-pages > summary').first().click();
   await page.screenshot({path:path.resolve(`work/sch-library-${scheme}-mobile.png`),fullPage:true});
   // Theme pairs are measured, not inferred from one theme.
   const ratios=await page.evaluate(()=>{
    const c=getComputedStyle(document.documentElement),lum=hex=>{const a=hex.trim().replace('#','').match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*a[0]+.7152*a[1]+.0722*a[2];};
    const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);const bg=lum(c.getPropertyValue('--card'));
    return ['--text','--muted','--accent','--ok','--bad'].map(n=>({n,ratio:contrast(lum(c.getPropertyValue(n)),bg)}));
   });for(const r of ratios)assert.ok(r.ratio>=4.5,`${scheme} ${r.n} ${r.ratio}`);
   await page.goto(base+'theory.html');await page.evaluate(()=>document.fonts.ready);
   await page.setViewportSize({width:1280,height:840});
   assert.equal(await page.locator('#browseItems [data-book]').count(),await page.locator('#theoryBook option').count()-1);
   const first=page.locator('#browseItems [data-book]').first();
   const book=await first.getAttribute('data-book');
   await first.focus();await page.keyboard.press('Enter');
   assert.equal(await page.locator('#theoryBook').inputValue(),book);
   assert.ok(await page.locator('#browseItems a').count()>0);
   await page.locator('#browseAll').click();
   assert.equal(await page.locator('#theoryBook').inputValue(),'');
   await page.locator('#theorySearch').fill('missingtopic--000011');
   assert.equal(await page.locator('#browseItems a').count(),0);
   await page.locator('#libraryReset').click();
   assert.equal(await page.locator('#theorySearch').inputValue(),'');
   assert(await page.locator('#theorySearch').evaluate(n=>document.activeElement===n));
   await page.setViewportSize({width:390,height:844});
   await page.locator('#theorySearch').fill('백내장');await page.locator('#theoryList a').filter({hasText:'백내장'}).first().click();
   await page.waitForFunction(()=>document.querySelector('#theoryContent').textContent.length>300);
   for(const width of [320,390,768,1024,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${scheme} theory ${width}`);}
   const images=await page.locator('#theoryContent img').evaluateAll(ns=>ns.map(n=>({w:n.getAttribute('width'),h:n.getAttribute('height')})));assert.ok(images.every(x=>x.w&&x.h),'theory image space reserved');
   await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.resolve(`work/sch-theory-${scheme}-desktop.png`),fullPage:false});
   await page.close();
  }
  assert.deepEqual(errors,[]);console.log('UI passed: both themes, five widths, 44px targets, contrast, local font, reduced motion, disclosures, modal keyboard focus, image dimensions and theory reading.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
