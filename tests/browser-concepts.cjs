const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(10000);
  await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
  await page.goto(base+'?subject=ob&concept=src-ob-93');
  const card=page.locator('.reading-card');
  await card.waitFor();
  assert.equal(await card.locator('h2').textContent(),'난산');
  assert.equal(await card.locator('.choice,.explain,.actions').count(),0);
  assert.equal(await page.locator('#readingAllYears').isChecked(),false);
  assert.equal(await card.locator('.source-clip img').count(),3);
  for(const img of await card.locator('.source-clip img').all()){
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(i=>i.decode());
  }
  await card.locator('[data-reading=review]').click();
  await card.locator('a[href="#review-concepts"]').click();
  const open=page.locator('#conceptList .concept-open');
  await open.waitFor();
  assert.equal(await open.textContent(),'난산');
  await open.click();
  await card.locator('[data-reading=read]').click();
  await card.locator('.reading-links button').click();
  await page.locator('#q180').waitFor();
  await page.locator('#prev').click();
  await card.waitFor();
  assert.equal(await card.locator('[data-reading=read]').getAttribute('aria-pressed'),'true');
  await page.goto(base+'?subject=ob&question=207');
  const graph=page.locator('#q207 .corrected-figure img');
  await graph.waitFor();await graph.evaluate(i=>i.decode());
  assert.match(await graph.getAttribute('src'),/ob\/p0109\.webp/);
  assert.deepEqual(await page.evaluate(()=>{
    const q=SCHSubjects.subjects.find(s=>s.id==='ob').items.find(q=>q.no==207);
    const f=SCHContentCore.figurePage(q,[]);
    return [q.answer,q.choices.length,f.rect.map((x,i)=>Math.round(x/f.size[i%2]*10000))];
  }),[[5],5,[716,4070,8332,6400]]);
  await page.goto(base+'?subject=uro&question=234');
  await page.locator('#q234').waitFor();
  await page.locator('#next').click();
  await page.locator('#q236').waitFor();
  await page.goto(base+'?subject=uro&question=235');
  await page.locator('#q235 .linked-question-notice').first().waitFor();
  await page.goto(base+'theory.html?from=concepts');
  const key=await page.evaluate(()=>Object.keys(window.DAPCHIGI_THEORY_INDEX.entries)[0]);
  await page.goto(base+'theory.html?from=concepts&id='+encodeURIComponent(key));
  await page.locator('#reviewTheory').click();
  assert.equal(await page.locator('#reviewTheory').getAttribute('aria-pressed'),'true');
  await page.goto(base+'index.html#review-concepts');
  await page.locator('#conceptKind').selectOption('theory');
  await open.waitFor();
  assert.equal(new URL(await open.getAttribute('href'),base).searchParams.get('id'),key);
  await page.locator('.concept-remove').click();
  assert.equal(await open.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Verified real source cards, reading state, question navigation and KMLE notebook on mobile.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
