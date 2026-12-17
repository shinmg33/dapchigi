const {chromium}=require('playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
const capture=process.env.SCH_CAPTURE;
global.window={};require('../data.js');
const items=window.DAPCHIGI.subjects.flatMap(s=>s.items.map(q=>[s.id+':'+q.no,q]));
const bank=new Map(items);
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const [width,colorScheme] of [[390,'dark'],[1280,'light']]){
   const page=await browser.newPage({viewport:{width,height:width===390?844:950},serviceWorkers:'block',colorScheme,reducedMotion:'reduce'});
   const errors=[];
   page.setDefaultTimeout(15000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
   const progress=()=>page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1'));
   const save=async(name)=>{if(capture)await page.screenshot({path:path.join(capture,name+'-'+width+'.png')})};
   const open=async(sid,no)=>{
    await page.goto(base+'?subject='+sid+'&question='+no);
    await page.locator('.card[data-sid="'+sid+'"][data-no="'+no+'"]').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   };
   const opts=page.locator('.choices');
   const cross=n=>opts.locator('[data-eliminate="'+n+'"]');
   await open('ob','115');
   const zone=page.locator('.card .stem-zone');
   assert.equal(await zone.locator('.statement-line').count(),5);
   assert.equal(await zone.locator('button').count(),0);
   assert.equal(await zone.textContent(),bank.get('ob:115').stem);
   assert.equal(await opts.locator('.eliminate-btn').count(),5);
   const prev=await progress();
   await save('sample');
   await cross(2).click();
   assert.equal(await cross(2).getAttribute('aria-pressed'),'true');
   assert(await opts.locator('.choice').nth(1).isDisabled());
   await page.keyboard.press('2');
   assert.equal(await progress(),prev);
   await save('crossed');
   if(capture){
    await zone.locator('.statement-box').evaluate(n=>n.scrollIntoView({block:'start'}));
    await page.waitForFunction(()=>document.querySelector('.statement-box').getBoundingClientRect().top<130);
    await save('statements');
   }
   await cross(2).click();
   assert(await opts.locator('.choice').nth(1).isEnabled());
   await opts.locator('.choice').nth(4).click();
   assert(JSON.parse(await progress()).ob['115'].ok);
   assert.equal(await opts.locator('.eliminate-btn').count(),0);
   await page.getByRole('button',{name:'다시 풀기',exact:true}).first().click();
   assert.equal(await opts.locator('.is-eliminated').count(),0);
   await open('ob','83-1');
   assert.equal(await zone.locator('.statement-box').count(),0);
   const before=await progress();
   await cross(3).click();
   await page.locator('.memo-btn').click();
   assert.equal(await cross(3).getAttribute('aria-pressed'),'true');
   assert.equal(await progress(),before);
   await opts.locator('.choice').first().click();
   assert(JSON.parse(await progress()).ob['83-1'].ok);
   await open('ob','365-2');
   await opts.locator('.choice').first().click();
   await cross(1).click();
   assert.equal(await opts.locator('.selected').count(),0);
   await cross(1).click();
   for(const n of [1,3])await opts.locator('.choice').nth(n-1).click();
   await page.locator('.actions button').filter({hasText:'채점 ('}).first().click();
   assert(JSON.parse(await progress()).ob['365-2'].ok);
   if(width===390){
    await open('ns','242');
    const compact=page.locator('#floatingNumbers');
    await compact.waitFor();
    await compact.locator('[data-answer="3"]').click();
    await compact.locator('[data-eliminate="3"]').click();
    assert(await opts.locator('.choice').nth(2).isDisabled());
    await page.waitForFunction(()=>document.querySelector('#floatingSubmit').disabled);
    await save('floating');
    await page.locator('#floatingExpand').click();
    const full=page.locator('#floatingChoices');
    assert(await full.locator('[data-answer="3"]').isDisabled());
    await full.locator('[data-eliminate="3"]').click();
    assert(await opts.locator('.choice').nth(2).isEnabled());
    await open('pedi','632');
    await compact.locator('[data-eliminate="2"]').click();
    assert(await opts.locator('.choice').nth(1).isDisabled());
    await compact.locator('.floating-zoom').nth(1).click();
    await page.locator('#lightbox').waitFor();
   }
   assert.deepEqual(errors,[]);
   await page.close();
   console.log(width,'statement set, independent elimination, restore, submission and retry passed');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
