const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const reviews=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/grouped-review.json'),'utf8'));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   if(localStorage.getItem('group-seed'))return;localStorage.setItem('group-seed','1');
   localStorage.setItem('dapchigi.progress.v1',JSON.stringify({eye:{'pdf-0269':{picked:[5],ok:true,attempts:1,wrongCount:0}}}));
   localStorage.setItem('dapchigi.notes.v1',JSON.stringify({eye:{'pdf-0269':'유지할 메모'}}));
  });
  const open=async(sid,no)=>{await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('.stem-zone').waitFor();};
  let count=0;
  for(const [sid,rs] of Object.entries(reviews))for(const [no,r] of Object.entries(rs))for(const entry of [{...r,no},...(r.children||[])]){
   await open(sid,entry.no);
   assert.equal(await page.locator('.explain').count(),0,`${sid}:${entry.no} blind`);
   await page.getByRole('button',{name:'해설 보기',exact:true}).click();
   if(entry.changes.originalAnswerText)assert.equal((await page.locator('.explain > .source-explanation').textContent()).trim(),entry.changes.originalAnswerText.trim(),`${sid}:${entry.no}`);
   assert.equal(await page.locator('.ai-generated-explanation[open]').count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${sid}:${entry.no} width`);count++;
  }
  await open('an','pdf-0196');assert.doesNotMatch(await page.locator('.stem-zone').innerText(),/2가지/);
  await page.locator('.choice').nth(4).click();assert.equal(await page.locator('.result').innerText(),'정답');
  await page.locator('.grouped-questions summary').click();
  await page.locator('.grouped-questions a').filter({hasText:'2학년 마취통증의학 25-12'}).click();
  await page.locator('.stem-zone').waitFor();assert.equal(await page.locator('.explain').count(),0);
  await page.locator('.choice').nth(3).click();assert.equal(await page.locator('.result').innerText(),'정답');
  await open('an','pdf-0195');await page.locator('.choice').nth(1).click();await page.locator('.choice').nth(3).click();
  await page.getByRole('button',{name:'채점 (2개 고르기)',exact:true}).click();assert.equal(await page.locator('.result').innerText(),'정답');
  await open('eye','pdf-0269');assert.equal(await page.locator('.grading-revised').count(),1);
  assert.equal(await page.locator('.choice:disabled').count(),0);await page.locator('.choice').first().click();assert.equal(await page.locator('.result').innerText(),'정답');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).eye['pdf-0269']),'유지할 메모');
  await page.reload();await page.locator('.result').waitFor();assert.equal(await page.locator('.grading-revised').count(),0);
  await open('og','42');for(const i of [0,1,5])await page.locator('.choice').nth(i).click();await page.getByRole('button',{name:'채점 (3개 고르기)',exact:true}).click();assert.equal(await page.locator('.result').innerText(),'정답');
  await open('derm','20-3');assert.equal(await page.locator('.question-figures canvas,.question-figures .source-clip').count()>0,true);
  await page.screenshot({path:path.resolve('work/grouped-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});await open('an','pdf-0196');await page.getByRole('button',{name:'다시 풀기',exact:true}).click();await page.locator('.choice').nth(4).click();
  await page.locator('.grouped-questions summary').click();await page.screenshot({path:path.resolve('work/grouped-desktop.png'),fullPage:true});
  assert.equal(count,176);assert.deepEqual(errors,[]);console.log('Grouped review passed: 176 cards, 51 added questions, scoped explanations, separate grading, stale result preservation, navigation and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
