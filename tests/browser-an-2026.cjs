const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
const expected=[2,3,5,2,2,4,3,1,4,5,3,1,1,4,4,[3,5],3,4,3,3,2,5,4,2,1];
const receipt=require('../content/intake/an-2026-2.json');
const compact=s=>s.replace(/\s+/g,'');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const errors=[];
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
  async function open(n){
   const no='an-2026-2-'+n;
   await page.goto(base+'?subject=an&question='+no+'&view=single&filter=all&year=',{waitUntil:'domcontentloaded'});
   const card=page.locator('article[data-sid="an"][data-no="'+no+'"]');
   await card.locator('button.choice').first().waitFor();
   return card;
  }
  const notice=page.locator('#examNotice');
  await open(10);
  await notice.waitFor();
  assert.equal(await notice.locator('span').innerText(),'2026학년도 본2 마취통증의학과 25문항 추가했습니다');
  await page.reload();
  await notice.waitFor();
  if(process.env.SCH_CAPTURE)await page.screenshot({path:'work/notice.png'});
  await notice.getByRole('button',{name:'확인',exact:true}).click();
  await notice.waitFor({state:'hidden'});
  await page.reload();
  await page.locator('article button.choice').first().waitFor();
  assert.equal(await notice.isVisible(),false);
  const order=[10,11,19,16,...expected.map((_,i)=>i+1).filter(n=>![10,11,19,16].includes(n))];
  for(const n of order){
   const card=await open(n), q=receipt.items[n-1];
   const choices=card.locator('button.choice');
   assert.equal(await choices.count(),5);
   assert.equal(await card.locator('.explain,.correct').count(),0);
   assert.deepEqual((await choices.locator('.choice-content').allTextContents()).map(compact),q.choices.map(compact),'choices '+n);
   if(n===10){
    const img=card.locator('.question-figures img');
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(i=>i.decode());
    assert.ok(await img.evaluate(i=>i.naturalWidth>0));
   }
   if(n===11||n===19){
    const rows=await card.locator('.source-table tr').evaluateAll(rows=>rows.map(row=>[...row.cells].map(td=>td.innerText.trim())));
    assert.equal(rows.length,4,JSON.stringify(rows));
    assert.equal(rows.every(row=>row.length===4),true);
    assert.deepEqual(rows.map(row=>row.map(compact)),q.stem.split('\n').filter(t=>t.includes('  ')).map(row=>row.split('  ').map(compact)));
   }
   if(process.env.SCH_CAPTURE&&[10,11,19].includes(n))await card.screenshot({path:'work/card'+n+'.png'});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+n);
   const answers=[expected[n-1]].flat();
   await choices.nth(answers[0]-1).click();
   await card.locator('.explain').waitFor();
   assert.equal(await card.evaluate(el=>el.classList.contains('done-ok')),true,'grade '+n);
   assert.equal(await card.locator('.choice.correct').count(),answers.length);
   assert.equal(compact(await card.locator('.source-explanation').first().innerText()),compact(q.learnerExplanation),'explanation '+n);
   if(n===16){
    for(const k of [2,5]){
     await card.getByRole('button',{name:'다시 풀기',exact:true}).click();
     await choices.nth(k-1).click();
     await card.locator('.explain').waitFor();
     assert.equal(await card.evaluate(el=>el.classList.contains('done-ok')),k===5);
    }
   }
   console.log('passed',n);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
