'use strict';
// No server, uploads, account or registration. Exercise the real editor and
// autosave queue with synthetic page pixels and an in-memory resume response.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const base='http://127.0.0.1:8799/dapchigi/';

function fixture(){
  const items=Array.from({length:7},(_,i)=>{
    const number=String(i+1),hold=number==='5';
    const original={number,stem:number+'번 모의 문항',choices:['가','나','다','라','마'],
      answer:hold?[]:number==='6'?[2,4]:[2],kind:'choice',explanation:hold?'판독 불가':'정답 ②\n'+number+'번의 근거',
      hide:false,repeat:'',reason:'',reviewed:false,basis:'mock-'+number};
    // The SQLite checkpoint canonicalizes key order. The newly extracted
    // original uses the construction order in exam_editor.candidate().
    const draft=Object.fromEntries(Object.keys(original).sort().map(k=>[k,structuredClone(original[k])]));
    if(number==='7')draft.stem='이미 수정된 지문';
    const y=i*160;
    const regions=['question','answer'].map((role,j)=>({
      role,page:1,size:[600,1120],rect:[0,y+(j?110:0),600,y+(j?160:110)]
    }));
    return {draft,original,labels:'',ox:null,shared:'',raw:original.stem,rawAnswer:original.explanation,
      notes:hold?['정답을 확정할 수 없어 채점을 보류했습니다.']:[],regions};
  });
  const meta={sid:'os',source:'모의 시험',section:'',year:2026,grade:'2',numbers:items.map(r=>r.draft.number)};
  return {step:2,job:'mock',pg:0,pos:0,updated:Date.now(),meta,items,pages:[{size:[600,1120],parts:[]}],layout:[[]],
    form:{Subject:'os',Section:'',Source:meta.source,Year:'2026',Grade:'2',Count:'7',Numbers:'',Custom:false}};
}

async function run(browser,width){
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width,height:920}});
  const errors=[],data=fixture();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  const image=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=600;c.height=1120;
    const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
    g.fillStyle='black';g.font='20px sans-serif';
    for(let i=0;i<7;i++){
      g.fillText((i+1)+'번 모의 문항',10,160*i+30);
      g.fillText('① 가   ② 나   ③ 다   ④ 라   ⑤ 마',10,160*i+75);
      g.fillText(i===4?'판독 불가':i===5?'정답 ②④':'정답 ②  '+(i+1)+'번의 근거',10,160*i+140);
    }
    return c.toDataURL('image/webp').split(',')[1];
  });
  const scripts={
    'question-bank.js':'window.DAPCHIGI={subjects:[{id:"os",title:"정형외과학",items:[]}],sourceDocuments:{}};',
    'offline-data.js':'window.DAPCHIGI_OFFLINE={bankSha256:"mock",assets:[]};',
    'bank-anchors.js':'window.SCHBankAnchors={bank:"mock",items:{}};',
    'content-client.js':'window.SCHContent={originals:new Map()};',
    'vendor/firebase.js':'','cloud-config.js':'window.DAPCHIGI_CLOUD=null;'
  };
  await page.route('**/*',async route=>{
    const req=route.request(),file=req.url().startsWith(base)?req.url().slice(base.length).split('?')[0]:'';
    if(req.method()==='GET'){
      if(Object.hasOwn(scripts,file))return route.fulfill({contentType:'application/javascript',body:scripts[file]});
      if(/^[a-z-]+\.(js|css|html)$/.test(file)||file==='assets/fonts/PretendardVariable.woff2')
        return route.fulfill({path:path.join(root,file)});
      if(file.startsWith('icons/'))return route.fulfill({status:204});
    }
    if(file==='_bank/session')return route.fulfill({json:{ready:true}});
    if(file==='_bank/exam-drafts')return route.fulfill({json:{drafts:[{
      id:'mock',step:2,number:'1',sid:'os',source:data.meta.source,total:7,done:0,updated:data.updated
    }]}});
    if(file==='_bank/exam-resume')return route.fulfill({json:data});
    if(file==='_bank/exam-page')return route.fulfill({json:{image}});
    if(file==='_bank/exam-update'){
      const {edits,seq}=req.postDataJSON();
      for(const [i,edit]of Object.entries(edits||{}))data.items[i].draft=edit;
      return route.fulfill({json:{seq,updated:Date.now()}});
    }
    errors.push('Unexpected request: '+req.url());
    return route.abort();
  });
  const at=id=>page.locator('#'+id),click=id=>at(id).click();
  const saved=()=>page.locator('#exSaved[data-state=ok]').waitFor();
  const reviewed=()=>data.items.filter(r=>r.draft.reviewed).map(r=>r.draft.number);
  const rows=page.locator('#exCompareRows section');
  const toggle=i=>rows.nth(i).locator('button').click();
  const compare=async()=>{
    await click('exBatch');
    await page.locator('#exAccept:enabled').waitFor();
  };
  try{
    await page.goto(base+'bank-editor.html?task=exams#local=mock');
    await page.locator('#examRows .primary').click();
    await page.locator('#exCrops canvas').first().waitFor();
    assert.equal(await at('exRisk').innerText(),'확인 필요 1');
    assert.equal(await at('exBatch').innerText(),'한꺼번에 대조 4');
    assert.equal(await at('exBatch').isVisible(),true);
    await at('exStem').fill('검토 전 수정');
    await saved();
    assert.equal(await at('exBatch').innerText(),'한꺼번에 대조 3');
    page.once('dialog',d=>d.accept());
    await click('exRestore');
    await compare();
    assert.deepEqual(await rows.locator('.section strong').allTextContents(),['1번 · 1쪽','2번 · 1쪽','3번 · 1쪽','4번 · 1쪽']);
    assert.equal(await rows.locator('canvas').count(),8);
    assert.equal(await rows.nth(0).locator('.key').first().innerText(),'2. 나');
    assert.match(await rows.nth(0).innerText(),/1번의 근거/);
    assert.ok(await at('exCompare').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await click('exCloseCompare');await saved();
    assert.deepEqual(reviewed(),[]);
    await compare();
    for(let i=0;i<4;i++)await toggle(i);
    assert.ok(await at('exAccept').isDisabled());
    await toggle(1);await toggle(2);
    assert.equal(await rows.nth(0).locator('.pair').isVisible(),false);
    assert.equal(await at('exAccept').innerText(),'대조한 2문항 검토 완료');
    await click('exAccept');await saved();
    assert.deepEqual(reviewed(),['2','3']);
    assert.equal(await at('exProgress').innerText(),'검토 완료 2 / 7문항');
    assert.ok(await at('exNext').isDisabled());
    await page.locator('#exList button').nth(1).click();
    assert.ok(await at('exDone').isDisabled());
    await at('exStem').fill('검토 후 수정');await saved();
    assert.deepEqual(reviewed(),['3']);
    assert.ok(await at('exDone').isEnabled());
    await click('exRisk');
    assert.equal(await at('exHeading').innerText(),'5번 문항');
    assert.equal(await at('exAnswer').innerText(),'채점 보류');
    await click('exDone');await saved();
    assert.ok(await at('exRisk').isHidden());
    assert.deepEqual(data.items[4].draft.answer,[]);
    await compare();
    assert.deepEqual(await rows.locator('.section strong').allTextContents(),['1번 · 1쪽','4번 · 1쪽']);
    await click('exAccept');await saved();
    assert.deepEqual(reviewed(),['1','3','4','5']);
    assert.ok(await at('exBatch').isHidden());
    for(const i of [1,5,6]){
      await page.locator('#exList button').nth(i).click();
      await click('exDone');
    }
    await saved();
    assert.ok(await at('exNext').isEnabled());
    await at('exExplanation').fill('해설을 다시 편집');await saved();
    assert.ok(await at('exNext').isDisabled());
    assert.equal(reviewed().length,6);
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error({width,errors,status:await page.locator('#banner,#exStatus').allTextContents().catch(()=>[])});
    throw e;
  }finally{await page.close();}
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const width of [1360,390])await run(browser,width);
    console.log('Exam batch passed: resumed edits, comparison, exclusion, grading hold, individual review, autosave and re-opening on edit.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
