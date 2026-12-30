const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../question-bank.js'),'utf8').replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
const source=q=>q.learnerExplanation||q.questionExplanation||q.recoveredExplanation||q.originalAnswerText||'';
const candidates=data.subjects.map(s=>({...s,items:s.items.filter(q=>/(?:^|\n)[ \t]*[•●◦▪▫‣][ \t]*\r?\n/u.test(source(q)||(q.bodyHtml||'').replace(/<[^>]+>/g,'\n')))})).filter(s=>s.items.length);
// Match the application's offset walker: exclude typeset copies, retain raw math.
const highlightText=root=>root.evaluate(el=>{
 const walker=SCHMath.walker(el);let text='';
 for(let node=walker.nextNode();node;node=walker.nextNode())text+=node.nodeValue;
 return text;
});
const displayUnits=text=>require('../formula.js').plain(text);
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark',serviceWorkers:'block'});
  if(!process.env.SCH_LIVE_BULLET_TEST)await context.route('**/question-bank.js',route=>route.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI = '+JSON.stringify({...data,subjects:candidates,count:candidates.reduce((n,s)=>n+s.items.length,0)})+';'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'an',view:'single',year:'',filter:'all'})));
  async function open(sid,no){
   await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('.stem-zone').waitFor();
   assert.equal(await page.locator('.explain').count(),0);
   await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  }
  let questions=0,bullets=0;
  for(const s of candidates)for(const q of s.items){
   if(process.env.SCH_LIVE_BULLET_TEST&&!['an:pdf-0215','pm:898','eye:pdf-0015','lm2:pdf-0059-2'].includes(s.id+':'+q.no))continue;
   await open(s.id,q.no);
   const zone=source(q)?(q.learnerExplanation?'learner-explain':q.questionExplanation?'question-explain':q.recoveredExplanation?'recovered-explain':'source-explain'):'explain';
   const expected=source(require('../proofreading.js').display(q))||await page.evaluate(html=>{const el=document.createElement('div');el.innerHTML=html;return el.textContent},q.bodyHtml);
   assert.equal(await highlightText(page.locator(`[data-hl-zone="${zone}"]`)),displayUnits(expected),`${s.id}:${q.no}: saved text offsets`);
   const leads=page.locator('.explain .source-bullet-lead');const count=await leads.count();assert.ok(count>0);
   for(const lead of await leads.all()){
    assert.ok(!/[\r\n]/.test(await lead.innerText()),'bullet and following text are on the same line');
    const lines=await lead.evaluate(n=>n.getClientRects().length);assert.equal(lines,1);
   }
   assert.ok(!/(?:^|\n)[ \t]*[•●◦▪▫‣][ \t]*\n/u.test(await page.locator('.explain > [data-hl-zone]').innerText()));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.equal(await page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1')),null);
   questions++;bullets+=count;
  }
  await open('an','pdf-0215');
  assert.equal(await page.locator('.source-table tr').count(),11,'table rows stay intact');
  await page.locator('.source-bullet-lead').nth(2).evaluate(n=>n.scrollIntoView({block:'start'}));await page.evaluate(()=>scrollBy(0,-130));
  await page.screenshot({path:path.resolve('work/bullets-mobile.png')});
  const phrases=['Epidural 장단점','•\n장점: 카테터로 지속','금기: 환자 거부'];
  const saved=await page.evaluate(phrases=>{
   const text=document.querySelector('[data-hl-zone="explain"]').textContent;
   const highlights=phrases.map(phrase=>{const start=text.indexOf(phrase);if(start<0)throw Error(phrase);return {zone:'explain',start,end:start+phrase.length,color:'yellow'}});
   const json=JSON.stringify({an:{'pdf-0215':highlights}});localStorage.setItem('dapchigi.highlights.v1',json);return json;
  },phrases);
  await page.reload();await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  for(let i=0;i<phrases.length;i++)assert.equal((await page.locator(`mark[data-hl-idx="${i}"]`).allTextContents()).join(''),phrases[i]);
  assert.equal(await page.evaluate(()=>localStorage.getItem('dapchigi.highlights.v1')),saved);
  await page.setViewportSize({width:1440,height:950});await page.emulateMedia({colorScheme:'light'});
  await page.locator('.source-bullet-lead').nth(2).evaluate(n=>n.scrollIntoView({block:'start'}));await page.evaluate(()=>scrollBy(0,-130));
  await page.screenshot({path:path.resolve('work/bullets-desktop.png')});
  // Exercise layout-only edge cases through the real explanation renderer.
  if(!process.env.SCH_LIVE_BULLET_TEST){
   const text='제목\n•\n\n항목 하나\n이어지는 설명\n\n다음 문단\n● \r\n  항목 둘\n• 이미 붙은 항목\n○\nX\n①\n선지\n-\n구분선\n•';
   const q={...candidates.find(s=>s.id==='an').items.find(q=>q.no==='pdf-0215'),originalAnswerText:text,bodyHtml:'',sourceTables:null,sourceTableImages:null};
   await context.unroute('**/question-bank.js');
   await context.route('**/question-bank.js',route=>route.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI = '+JSON.stringify({...data,count:1,subjects:[{...data.subjects.find(s=>s.id==='an'),items:[q]}]})+';'}));
   await open('an',q.no);
   const zone=page.locator('[data-hl-zone="source-explain"]');
   assert.equal(await zone.textContent(),text);assert.equal(await zone.locator('.source-bullet-lead').count(),4);
   const visible=await zone.innerText();
   assert.match(visible,/• 항목 하나\n이어지는 설명\n\n다음 문단\n● 항목 둘/);
   assert.match(visible,/○\nX\n① 선지\n- 구분선\n•$/);
  }
  assert.deepEqual(errors,[]);
  console.log(`Bullets passed: ${questions} questions, ${bullets} markers; same-line layout, exact source/highlight offsets, paragraph boundaries, tables and mobile/desktop.`);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
