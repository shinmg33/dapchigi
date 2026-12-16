const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true});
 const p=await browser.newPage({viewport:{width:390,height:850},hasTouch:true,colorScheme:'dark',serviceWorkers:'block'});
 p.setDefaultTimeout(8000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const snap=name=>process.env.SCH_CAPTURE&&p.screenshot({path:path.join(process.env.SCH_CAPTURE,name+'.png')});
 try{
 await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
 await p.goto(base+'?subject=ob&question=49');
 await p.locator('.open-ink').first().click();
 const surface=p.locator('#inkPaper svg');await surface.waitFor();
 assert.equal(await p.locator('#inkReveal').innerText(),'해설 보기');
 await p.locator('#inkReveal').click();
 await snap('sheet-lightweight');
 await p.locator('#inkFocus').tap();assert(await p.locator('.ink-strip').isHidden());
 await p.locator('#inkFocus').tap();
 await p.locator('.inkTools [data-tool=line]').tap();await p.locator('#inkSizes button').last().tap();
 const stage=await surface.boundingBox();await p.mouse.move(stage.x+50,stage.y+40);
 await p.mouse.down();await p.mouse.move(stage.x+80,stage.y+70);await p.mouse.move(stage.x+150,stage.y+40);await p.mouse.up();
 assert.match(await surface.locator('path').getAttribute('d'),/^M[^Q]+L[^Q]+$/);
 assert.equal(await surface.locator('path').getAttribute('stroke-width'),'7');
 await p.locator('#inkUndo').tap();await p.locator('.inkTools [data-tool=pen]').tap();await p.locator('#inkSizes button').nth(1).tap();
 const r=await surface.boundingBox();
 const point=(x,y)=>p.mouse.move(r.x+x,r.y+y,{steps:7});
 await point(42,55);await p.mouse.down();await point(100,61);await point(198,57);await p.waitForTimeout(630);
 const line=await p.locator('#inkPaper path').first().getAttribute('d');assert.match(line,/L/);assert(!line.includes('Q'));await p.mouse.up();
 await p.locator('#inkUndo').click();assert.equal(await p.locator('#inkPaper path').count(),0);await p.locator('#inkRedo').click();
 await p.locator('[data-tool=marker]').click();
 const cdp=await p.context().newCDPSession(p);
 for(const [type,x] of [['touchStart',57],['touchMove',148],['touchEnd',0]])await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x:r.x+x,y:r.y+115}]:[]});
 await p.waitForFunction(()=>document.querySelectorAll('#inkPaper path').length===2);
 await p.locator('#inkOptions').click();await p.locator('#inkRGB input').first().fill('125');await p.locator('#inkRGB input').nth(1).click();
 assert.match(await p.locator('#inkColor').inputValue(),/^#7d/);
 const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('#inkExport').click()]);assert.match(dl.suggestedFilename(),/ob-49.png/);
 await snap('ink-mobile');
 await p.locator('#inkDone').click();await p.reload();await p.locator('.open-ink').filter({hasText:'있음'}).waitFor();
 await p.locator('#toggleBar').click();await p.locator('[data-collection=ink]').click();
 assert.equal(await p.locator('#reviewSubject option').count(),await p.evaluate(()=>SCHSubjects.subjects.length+1));assert.equal(await p.locator('#q49').count(),1);
 await p.locator('#toggleBar').click();await p.setViewportSize({width:1024,height:960});
 await p.locator('.open-ink').first().click();await surface.waitFor();assert.equal(await p.locator('#inkPaper path').count(),2);
 assert.equal(await p.locator('#inkPaper path').first().getAttribute('d'),line);
 await p.locator('#inkPlus').click();await p.locator('#inkFit').click();await p.locator('#inkOptions').click();await snap('ink-tablet');
 await p.locator('#inkBottom').check();
 for(const [width,height] of [[320,660],[360,760],[390,844],[640,360],[820,1180],[1024,960],[1280,800]]){
  await p.setViewportSize({width,height});
  assert(await p.locator('#inkPanel').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'settings '+width);
  assert(await p.locator('#inkEditor').evaluate(e=>[...e.querySelectorAll('header,footer,.ink-strip')].every(r=>r.scrollWidth<=r.clientWidth+1)),'toolbar '+width);
 }
 await p.locator('#inkDismiss').tap();await snap('ink-galaxy');
 assert((await p.locator('.ink-strip').boundingBox()).y>(await p.locator('#inkScroll').boundingBox()).y);
 await p.setViewportSize({width:1024,height:960});await p.locator('#inkOptions').tap();
 await p.locator('#inkBottom').uncheck();
 await p.locator('#inkStylus').check();await p.locator('#inkOptions').click();
 await p.locator('#inkTop').tap();
 const s=await surface.boundingBox();
 for(const [type,x] of [['mousePressed',50],['mouseMoved',245],['mouseReleased',245]])await cdp.send('Input.dispatchMouseEvent',{type,pointerType:'pen',x:s.x+x,y:s.y+90,button:'left',buttons:type==='mouseReleased'?0:1});
 await p.waitForFunction(()=>document.querySelectorAll('#inkPaper path').length===3);
 await p.locator('[data-tool=erase]').click();await p.mouse.click(s.x+150,s.y+90);assert.equal(await p.locator('#inkPaper path').count(),2);
 p.on('dialog',d=>d.accept());await p.locator('#inkOptions').click();await p.locator('#inkClear').click();await p.locator('#inkDone').click();
 await p.locator('#empty').waitFor();assert.match(await p.locator('#empty').innerText(),/손필기/);
 for(const key of ['path_cheonan1&question=pdf-0001','path_cheonan2&question=photo-001']){
  await p.goto(base+'?subject='+key);await p.locator('.open-ink').first().click();await surface.waitFor();await p.locator('#inkReveal').click();await p.locator('#inkDone').click();
 }
 assert.deepEqual(errors,[]);console.log('Pen, touch, hold straight, RGB, undo, redo, PNG, tablet reopening, collection, erasing, pathology sheets passed');
 }catch(e){await snap('ink-error');console.error(errors);throw e;}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
