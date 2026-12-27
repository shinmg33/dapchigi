const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../question-bank.js'),'utf8').replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},colorScheme:'dark',serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   if(sessionStorage.getItem('linked-seed'))return;sessionStorage.setItem('linked-seed','1');
   localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'an',view:'single',year:'2023',yearMode:'since',pos:{an:'pdf-0196'}}));
   localStorage.setItem('dapchigi.notes.v1',JSON.stringify({an:{'pdf-0195':'그대로 유지할 메모'}}));
  });
  const open=async(sid,no,params={})=>{
   await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no,...params}));
   await page.locator('.stem-zone').waitFor();
  };
  const exact=async(sid,no)=>{
   assert.equal(await page.locator('.card').count(),1);
   assert.equal(await page.locator('.card').getAttribute('id'),'q'+no);
   const views={lm2:'lm',lm3:'lm',lm4:'lm',path:'path_bucheon',path_cheonan1:'path_cheonan',path_cheonan2:'path_cheonan'};
   const combined=!!views[sid];
   assert.equal(new URL(page.url()).searchParams.get('subject'),views[sid]||sid);
   assert.equal(new URL(page.url()).searchParams.get('question'),combined?sid+'-'+no:no);
   assert.equal(await page.locator('.card').getAttribute('data-sid'),sid);
   const expected=data.subjects.find(s=>s.id===sid).items.find(q=>q.no===no);
   assert.ok((await page.locator('.meta').innerText()).replace(/\s+/g,' ').includes(expected.source.replace(/\s+/g,' ')),`${sid}:${no} source label`);
  };
  await open('an','pdf-0196');
  await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  await page.locator('.grouped-questions summary').click();
  await page.locator('.grouped-questions a').first().click();
  await page.locator('.stem-zone').waitFor();await exact('an','pdf-0195');
  assert.match(await page.locator('.stem-zone').innerText(),/수혈.*2가지/s);
  assert.equal(await page.locator('#year').inputValue(),'2023');
  assert.equal(await page.locator('.linked-question-notice').count(),1);
  assert.equal(await page.locator('.explain').count(),0);
  await page.screenshot({path:path.resolve('work/linked-question-mobile.png')});
  await page.reload();await page.locator('.stem-zone').waitFor();await exact('an','pdf-0195');
  await page.locator('.choice').nth(1).click();await page.locator('.choice').nth(3).click();
  await page.getByRole('button',{name:'채점 (2개 고르기)',exact:true}).click();assert.equal(await page.locator('.result').innerText(),'정답');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).an['pdf-0195']),'그대로 유지할 메모');
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.preferences.v1')));
  assert.equal(saved.app.year,'2023');assert.equal(saved.position.an,'pdf-0195');
  // A delayed preference snapshot cannot replace the explicitly opened exception.
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('dapchigi:remote',{detail:{
   progress:JSON.parse(localStorage.getItem('dapchigi.progress.v1')),notes:JSON.parse(localStorage.getItem('dapchigi.notes.v1')),
   preferences:{app:{subject:'an',year:'2023',view:'single'},position:{an:'pdf-0005'}}
  }})));
  await exact('an','pdf-0195');
  await page.getByRole('button',{name:'학습 목록으로 돌아가기',exact:true}).click();
  await exact('an','pdf-0005');assert.equal(await page.locator('.linked-question-notice').count(),0);
  assert.equal(await page.locator('#year').inputValue(),'2023');
  // Every published group link is exercised under filters excluding its target.
  // Retain the real groups but avoid repeatedly downloading the entire question bank.
  const fixture={...data,subjects:data.subjects.map(s=>({...s,items:s.items.filter(q=>q.sourceGroup?.length>1)})).filter(s=>s.items.length)};
  fixture.count=fixture.subjects.reduce((count,s)=>count+s.items.length,0);
  const payload='window.DAPCHIGI = '+JSON.stringify(fixture)+';';
  await page.route('**/question-bank.js',route=>route.fulfill({contentType:'application/javascript',body:payload}));
  let links=0;
  for(const s of data.subjects){
   const groups=new Map();
   for(const q of s.items)if(q.sourceGroup?.length>1)groups.set(q.sourceGroup.map(x=>x.no).sort().join(','),q.sourceGroup);
   for(const group of groups.values())for(const target of group){
    const from=group.find(q=>q.no!==target.no);
    await open(s.id,from.no,{filter:'twice',scopeAll:'true',query:'no-matching-question-928473',year:'2026',grade:'4'});
    await exact(s.id,from.no);
    await page.getByRole('button',{name:'해설 보기',exact:true}).click();
    await page.locator('.grouped-questions summary').click();
    const href='?'+new URLSearchParams({subject:s.id,question:target.no});
    await page.locator(`.grouped-questions a[href="${href}"]`).click();
    await page.waitForURL(url=>url.searchParams.get('question')===(/^(lm[234]|path|path_cheonan[12])$/.test(s.id)?s.id+'-'+target.no:target.no));await page.locator('.stem-zone').waitFor();
    await exact(s.id,target.no);
    assert.equal(await page.locator('#search').inputValue(),'no-matching-question-928473');
    assert.equal(await page.locator('.linked-question-notice').count(),1);links++;
   }
  }
  await page.unroute('**/question-bank.js');
  await page.setViewportSize({width:1440,height:900});
  await open('an','pdf-0195',{year:'2023',filter:'all',scopeAll:'false',query:'',grade:''});
  await exact('an','pdf-0195');await page.screenshot({path:path.resolve('work/linked-question-desktop.png')});
  await page.locator('#next').click();await exact('an','pdf-0005');
  await open('an','pdf-0195',{year:'2023'});
  await page.locator('#toggleBar').click();await page.selectOption('#year','2026');
  assert.equal(await page.locator('.linked-question-notice').count(),0);
  assert.notEqual(await page.locator('.card').getAttribute('id'),'qpdf-0195');
  // A link may initially fit local filters, before cloud filters arrive.
  await open('an','pdf-0195',{year:'',filter:'all',scopeAll:'false',query:'',grade:''});
  assert.equal(await page.locator('.linked-question-notice').count(),0);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('dapchigi:remote',{detail:{preferences:{app:{subject:'an',year:'2023',view:'single'},position:{an:'pdf-0005'}}}})));
  await exact('an','pdf-0195');assert.equal(await page.locator('.linked-question-notice').count(),1);
  // Ordinary in-filter reloads must continue accepting remote navigation.
  await open('an','pdf-0196',{year:'2023',view:'single'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('dapchigi:remote',{detail:{preferences:{app:{subject:'an',year:'2023',view:'single'},position:{an:'pdf-0197'}}}})));
  await exact('an','pdf-0197');
  assert.deepEqual(errors,[]);
  console.log(`Linked questions passed: ${links} grouped targets with excluding filters; 195/196 reproduction, reload, grading, saved filters/notes, delayed snapshot, return, next, filter change and normal remote navigation.`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
