const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const reviews=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/grouped-review.json'),'utf8'));
// The grouped archive precedes subsequent reviewed corrections. Compare each
// displayed solution with the approved entry in the compiled subject bank.
const subjects=new Map();
function expectedExplanation(sid,entry){
 if(!subjects.has(sid)){
   const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../bank',sid+'.json'),'utf8'));
   subjects.set(sid,new Map(data.items.map(q=>[q.no,q])));
 }
 const q=require('../proofreading.js').display(subjects.get(sid).get(entry.no));
 return q.learnerExplanation||q.questionExplanation||q.recoveredExplanation||q.originalAnswerText||entry.changes.originalAnswerText;
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Only load grouped cases for the repeated deep links.
  const bank=JSON.parse(fs.readFileSync(path.join(__dirname,'../question-bank.js'),'utf8')
    .slice('window.DAPCHIGI = '.length).trim().slice(0,-1));
  bank.subjects=bank.subjects.map(s=>({...s,items:s.items.filter(q=>q.groupedReview||q.sourceGroup)}))
    .filter(s=>s.items.length);
  bank.count=bank.subjects.reduce((n,s)=>n+s.items.length,0);
  const payload='window.DAPCHIGI = '+JSON.stringify(bank)+';';
  await page.route('**/question-bank.js',r=>r.fulfill({contentType:'application/javascript',body:payload}));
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
   const expected=expectedExplanation(sid,entry);
   if(expected){
    // KaTeX adds both visible and accessible copies next to the stored text.
    const source=await page.locator('.explain .source-explanation[data-hl-zone]').first().evaluate(node=>{
      const copy=node.cloneNode(true);
      copy.querySelectorAll('.sch-typeset').forEach(x=>x.remove());
      return copy.textContent.trim();
    });
    assert.equal(source,expected.trim(),`${sid}:${entry.no}`);
   }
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
