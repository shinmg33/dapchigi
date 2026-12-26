'use strict';
// Invoked by bank-editor-release.py exclusively on a disposable copy.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=new URL(process.env.SCH_TEST_URL);
assert.equal(src.hostname,'127.0.0.1');
assert.match(path.basename(path.dirname(process.cwd())),/^sch-editor-/);
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[];
  try{
    const p=await browser.newPage({viewport:{width:1320,height:950},serviceWorkers:'block'});
    p.setDefaultTimeout(15000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',d=>d.accept());
    const get=id=>p.locator('#'+id);
    const click=id=>get(id).click();
    const fill=(id,value)=>get(id).fill(value);
    await p.goto(src.href);
    await p.locator('#results button').first().waitFor();
    const size=await p.evaluate(()=>SCHContent.originals.size);
    assert.equal(await p.locator('#subject option').count(),24);
    assert.ok(!new URL(p.url()).hash);
    assert.ok(await get('tabs').isHidden());
    await click('audit');
    await p.waitForFunction(()=>document.querySelector('#banner').classList.contains('ok'),null,{timeout:110000});
    await click('flagged');
    assert.equal(await get('flagged').getAttribute('aria-pressed'),'true');
    await click('reset');
    await get('subject').selectOption('pm');
    await get('mode').selectOption('written');
    await get('year').selectOption('2015');
    await fill('search','pm~78');
    await p.waitForFunction(()=>document.querySelectorAll('#results button').length===1);
    await p.locator('[data-key="pm~78"]').click();
    assert.ok(await get('sid').isDisabled());
    await click('verify');
    assert.match(await get('status').innerText(),/구조 검사 통과/);
    assert.ok(await get('save').isDisabled());
    await fill('explanation','Temporary editor test only.');
    await click('verify');
    assert.match(await get('status').innerText(),/수정 이유/);
    await fill('reason','Disposable build verification.');
    async function verify(){
      await click('verify');
      await p.waitForFunction(()=>!document.getElementById('verify').disabled);
      assert.ok(await get('save').isEnabled(),await get('status').innerText());
    }
    async function save(key){
      await click('save');
      assert.match(await get('confirmInfo').innerText(),new RegExp(key));
      await click('commit');
      await p.waitForFunction(key=>document.querySelector('#banner.ok:not([hidden])')?.textContent.includes(key)||
        !!document.querySelector('#status.bad'),key,{timeout:125000});
      assert.ok(await get('banner').isVisible(),await get('status').textContent());
      await p.locator('[data-key="'+key+'"]').waitFor();
    }
    await verify();
    await fill('reason','Changed since verification.');
    assert.equal(await get('save').isDisabled(),true);
    await verify();
    await click('save');await click('cancel');
    assert.equal(await get('confirm').isVisible(),false);
    await save('pm~78');
    assert.equal(await p.evaluate(()=>SCHContent.originals.get('pm~78').learnerExplanation),'Temporary editor test only.');
    await click('new');
    await get('sid').selectOption('pm');await get('document').selectOption('pm.pdf');
    await fill('section','Test section');await fill('source','Temporary fixture');
    await fill('printed','900001');await fill('examYear','2025');
    await fill('stem','A new temporary question for a UI test?');
    for(let i=0;i<4;i++)await p.locator('#choices textarea').nth(i).fill('Sample '+(i+1));
    await p.getByRole('button',{name:'2번 정답',exact:true}).click();
    await p.getByRole('button',{name:'4번 정답',exact:true}).click();
    await click('verify');assert.match(await get('status').innerText(),/확인란/);
    await click('areaTab');
    await get('image').evaluate(img=>img.decode());
    await get('sheet').evaluate(el=>el.scrollIntoView({block:'center'}));
    async function crop(a,b){
      const r=await get('image').boundingBox();
      await p.mouse.move(r.x+18,r.y+r.height*a);
      await p.mouse.down();
      await p.mouse.move(r.x+r.width-20,r.y+r.height*b,{steps:4});await p.mouse.up();
    }
    await crop(.3,.39);await click('pickA');
    await crop(.32,.4);
    assert.match(await get('imageStatus').textContent(),/겹/);
    await crop(.42,.52);
    assert.equal(await get('areaCount').innerText(),'2');
    await fill('explanation','Synthetic answer region.');
    await get('reviewed').check();await verify();
    await save('pm~extra-pm-900001');
    const q=await p.evaluate(()=>SCHContent.originals.get('pm~extra-pm-900001'));
    assert.deepEqual(q.answer,[2,4]);assert.equal(q.sourceAnswerPages.length,1);
    assert.equal(await p.evaluate(()=>SCHContent.originals.size),size+1);
    await p.setViewportSize({width:375,height:812});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await p.locator('[data-key="pm~extra-pm-900001"]').click();
    await click('hold');await fill('reason','Pending confirmation.');
    await get('reviewed').check();await verify();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
    console.log('Verified search, full audit, revision, revalidation, new multiple choice, crops, mobile and grading hold.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
