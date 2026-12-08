const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const review=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/clinical-review.json'),'utf8'));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   if(localStorage.getItem('clinical-seeded'))return;
   localStorage.setItem('clinical-seeded','1');
   localStorage.setItem('dapchigi.notes.v1',JSON.stringify({em:{'294':'내 메모 유지'}}));
   localStorage.setItem('dapchigi.ainotes.v1',JSON.stringify({em:{'294':'내가 저장한 AI 답변'}}));
   localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({em:{'294':[{zone:'explain',start:0,end:3,color:'yellow'}]}}));
  });
  const open=async(sid,no)=>{await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('.stem-zone').waitFor();};
  let count=0;
  for(const [sid,entries] of Object.entries(review))for(const [no,r] of Object.entries(entries)){
   await open(sid,no);
   assert.equal(await page.locator('.explain,.ai-generated-explanation').count(),0,`${sid}:${no} starts blind`);
   await page.getByRole('button',{name:'해설 보기',exact:true}).click();
   assert.equal((await page.locator('.explain > .source-explanation').textContent()).trim(),r.changes.originalAnswerText.trim(),`${sid}:${no}`);
   assert.equal(await page.locator('.study-explanation,.previous-explanation,.revised-explanation').count(),0);
   assert.equal(await page.locator('.ai-generated-explanation[open]').count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));count++;
  }
  await open('em','294');
  await page.locator('.choice').nth(0).click();await page.locator('.choice').nth(10).click();
  await page.getByRole('button',{name:'채점 (2개 고르기)',exact:true}).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  assert.doesNotMatch(await page.locator('.explain').innerText(),/cardioversion/);
  assert.equal(await page.locator('.ai-generated-explanation').count(),0,'adequate original gets no bundled AI');
  const saved=await page.evaluate(()=>({memo:JSON.parse(localStorage.getItem('dapchigi.notes.v1')).em['294'],ai:JSON.parse(localStorage.getItem('dapchigi.ainotes.v1')).em['294'],hl:JSON.parse(localStorage.getItem('dapchigi.highlights.v1')).em['294']}));
  assert.equal(saved.memo,'내 메모 유지');assert.equal(saved.ai,'내가 저장한 AI 답변');assert.equal(saved.hl[0].zone,'explain');
  await open('em','294-3');await page.locator('.choice').nth(8).click();
  const ai=page.locator('.ai-generated-explanation');assert.equal(await ai.getAttribute('open'),null);
  assert.equal(await ai.locator('summary').innerText(),'AI 생성답변');
  await ai.locator('summary').click();assert.match(await ai.innerText(),/36시간/);
  assert.equal(await ai.locator('a').count(),1);
  await page.screenshot({path:path.resolve('work/clinical-ai-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'다시 풀기',exact:true}).click();assert.equal(await page.locator('.ai-generated-explanation').count(),0);
  await open('ns','297');await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'맞혔어요',exact:true}).count(),1);
  await page.setViewportSize({width:1440,height:1000});await open('em','294');await page.getByRole('button',{name:'다시 풀기',exact:true}).click();
  await page.screenshot({path:path.resolve('work/clinical-group-desktop.png'),fullPage:true});
  assert.equal(count,102);assert.deepEqual(errors,[]);
  console.log('Clinical review passed: 102 source-matched cards, blind review, 13-choice multi grading, opt-in AI, preserved personal data, self review and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
