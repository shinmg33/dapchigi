const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../question-bank.js'),'utf8').replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
const subjects=data.subjects.map(s=>({...s,items:s.items.filter(q=>q.sourceTables)})).filter(s=>s.items.length);
const fixture={...data,subjects,count:subjects.reduce((n,s)=>n+s.items.length,0)};
const oldStemText=stem=>stem.split(' / ').map(p=>p.includes(' | ')?p.split(' | ').map(c=>c.trim()).join(''):p).join('');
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
  if(!process.env.SCH_LIVE_TABLE_TEST)await context.route('**/question-bank.js',route=>route.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI = '+JSON.stringify(fixture)+';'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'an',view:'single',year:'',filter:'all'})));
  async function open(sid,no){
   await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('#q'+no+' .stem-zone').waitFor();
  }
  const progress=()=>page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1'));
  let checked=0,tables=0;
  for(const s of subjects)for(const q of s.items){
   if(process.env.SCH_LIVE_TABLE_TEST&&!['an:pdf-0215','ob:436','pm:772','os:pdf-0213','an:pdf-0068'].includes(s.id+':'+q.no))continue;
   await open(s.id,q.no);const before=await progress();
   assert.equal(await page.locator('.explain').count(),0,'explanation stays hidden before opening');
   const display=require('../proofreading.js').display(q);
   assert.equal(await highlightText(page.locator('.stem-zone')),displayUnits(q.sourceTables.question?.length ? display.stem.replaceAll(' / ','') : oldStemText(display.stem)),`${s.id}:${q.no} stem highlight offsets`);
   assert.equal(await page.locator('.stem-zone .source-table-block').count(),q.sourceTables.question?.length||0);
   await page.getByRole('button',{name:'해설 보기',exact:true}).click();
   // Three old PM fraction grids were replaced by reviewed KaTeX equations.
   const equations=q.sid==='pm'&&['813','934','940'].includes(q.no);
   if(q.sourceTables.explanation){
    const source=display.learnerExplanation||display.questionExplanation||display.recoveredExplanation||display.originalAnswerText;
    let zone=source?(q.learnerExplanation?'learner-explain':q.questionExplanation?'question-explain':q.recoveredExplanation?'recovered-explain':'source-explain'):'explain';
    while(source&&Object.hasOwn(q.priorReading||{},zone))zone='audit-'+zone;
    const expected=source||await page.evaluate(html=>{const n=document.createElement('div');n.innerHTML=html;return n.textContent},q.bodyHtml);
    assert.equal(await highlightText(page.locator(`[data-hl-zone="${zone}"]`)),displayUnits(expected),`${s.id}:${q.no} explanation retains all text`);
    assert.equal(await page.locator('.explain .source-table-block').count(),equations?0:q.sourceTables.explanation.length,s.id+':'+q.no);
    if(equations)assert.ok(await page.locator('.explain .katex').count()>=2,'reviewed fractions must render');
   }
   for(const [zone,layouts]of Object.entries(q.sourceTables)){
    if(equations&&zone==='explanation')continue;
    const blocks=page.locator((zone==='question'?'.stem-zone':'.explain')+' .source-table-block');
    for(let i=0;i<layouts.length;i++){
     const t=layouts[i],block=blocks.nth(i);tables++;
     if(t.mode==='table'){
      assert.equal(await block.locator('tr').count(),t.cells.length);
      assert.equal(await block.locator('td,th').count(),t.cells.flat().length);
     }else assert.equal(await block.locator('.source-clip img').getAttribute('src'),t.region.src);
    }
   }
   for(const [zone,paths]of Object.entries(q.sourceTableImages||{}))for(const src of paths){
    const selector=zone==='question'?'.card > .images':'.explain > .images';
    assert.equal(await page.locator(`${selector} img[src="${src}"]`).count(),0,'covered table image is not repeated');
   }
   assert.equal(await progress(),before,'opening a table never grades an answer');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${s.id}:${q.no} mobile overflow`);
   checked++;
  }
  await open('an','pdf-0215');await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  const table=page.locator('.source-table').first();
  assert.deepEqual((await table.locator('tr').first().locator('th').allTextContents()).map(t=>t.trim()),['구분','Spinal','Epidural']);
  assert.deepEqual((await table.locator('tr').nth(1).locator('td').allTextContents()).map(t=>t.trim()),['주입 위치','지주막하강 (CSF 내)','경막외강']);
  const before=await progress();
  await page.getByRole('button',{name:'표 원문 확대',exact:true}).first().click();
  await page.locator('#lightbox').waitFor({state:'visible'});
  assert.equal(await progress(),before);await page.keyboard.press('Escape');
  await table.evaluate(n=>n.scrollIntoView({block:'start'}));await page.evaluate(()=>scrollBy(0,-100));
  await page.screenshot({path:path.resolve('work/table-mobile-dark.png')});
  // A highlight saved with the previous plain-text DOM still points into a cell.
  await page.evaluate(()=>{
   const z=document.querySelector('[data-hl-zone="explain"]'),start=z.textContent.indexOf('지주막하강 (CSF 내)');
   localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({an:{'pdf-0215':[{zone:'explain',start,end:start+'지주막하강 (CSF 내)'.length,color:'yellow'}]}}));
  });
  await page.reload();await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.equal(await page.locator('.source-table mark').textContent(),'지주막하강 (CSF 내)');
  await page.setViewportSize({width:1440,height:950});await page.emulateMedia({colorScheme:'light'});
  await page.locator('.source-table').first().evaluate(n=>n.scrollIntoView({block:'start'}));await page.evaluate(()=>scrollBy(0,-100));
  await page.screenshot({path:path.resolve('work/table-desktop-light.png')});
  await open('os','pdf-0213');
  const crop=page.locator('.stem-zone .source-table-image');
  await crop.scrollIntoViewIfNeeded();await crop.locator('img').evaluate(img=>img.decode());
  await page.screenshot({path:path.resolve('work/table-question-source.png')});
  await page.setViewportSize({width:390,height:740});
  await page.locator('.choice').last().scrollIntoViewIfNeeded();
  await page.locator('#floatingFigureToggle').waitFor({state:'visible'});
  await page.locator('#floatingFigureToggle').click();
  assert.equal(await page.locator('#floatingFigures .floating-reference').count(),1,'one combined table, no duplicate figures');
  await page.locator('#floatingFigures .floating-reference').click();
  await page.locator('#lightbox').waitFor({state:'visible'});await page.keyboard.press('Escape');
  await open('ob','436');await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.ok(!(await page.locator('.source-table').innerText()).includes('|'));
  assert.equal(await page.locator('.source-table tr').count(),2);
  await page.locator('.source-table').evaluate(n=>n.scrollIntoView({block:'center'}));
  await page.screenshot({path:path.resolve('work/table-pipe.png')});
  assert.deepEqual(errors,[]);console.log(`Tables passed: ${checked} questions, ${tables} layouts; exact text/highlight offsets, mobile overflow, source zoom, hidden answers, no grading changes, desktop/light and mobile/dark.`);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
