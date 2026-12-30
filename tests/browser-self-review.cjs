const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';

// Keep the queue deterministic even if a source answer is corrected later.
const choices=['가','나','다'];
const items=[
  {stem:'단답형',legacySource:true,choices:[]},
  {stem:'정답 미확정',imported:true,gradingVersion:'review-v2'},
  {stem:'발문 미복원',stemMissing:true},
  {stem:'채점 보류',adminCorrection:{answerMode:'ungraded',revision:2,reason:'확인 중',explanation:'해설',references:[]}},
  {stem:'자동 채점',answer:[2]},
].map((item,i)=>({no:i+1,section:'연습',source:'2025년 / '+(i+1)+'번',year:2025,
  choices,answer:[],learnerExplanation:'원문 해설',...item}));
const bank={subjects:[{id:'ob',title:'산과학',items}]};
const labels={exclude:'오답노트에서 제외',include:'오답노트에 포함'};
const control=(card,action)=>card.locator('.actions [data-notebook="'+action+'"]');

async function checkControls(card,selected){
  await card.waitFor();
  // The list skips layout for distant questions with content-visibility:auto.
  await control(card,'exclude').scrollIntoViewIfNeeded();
  await control(card,'exclude').waitFor({state:'visible'});
  const buttons=card.getByRole('button',{name:/오답노트|맞혔어요|틀렸어요|복습할게요/});
  assert.equal(await buttons.count(),2,'only one pair of manual review buttons');
  for(const [action,label] of Object.entries(labels)){
    const button=control(card,action);
    assert.equal(await button.textContent(),label);
    assert.equal(await button.getAttribute('aria-pressed'),String(action===selected));
  }
  if(selected){
    assert.match(await card.locator('.result').textContent(),/풀이 완료/);
    assert.equal(await card.locator('.explain').isVisible(),true);
  }
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,
      serviceWorkers:'block',reducedMotion:'reduce'});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
    await page.route('**/question-bank.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI='+JSON.stringify(bank)+';'}));
    await page.addInitScript(()=>{
      if(!localStorage.getItem('dapchigi.prefs.v1'))localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({floatingAnswers:false}));
    });
    const card=no=>page.locator('#list .card[data-sid="ob"][data-no="'+no+'"]');
    const record=no=>page.evaluate(n=>JSON.parse(localStorage.getItem('dapchigi.progress.v1'))?.ob?.[n],no);
    async function list(filter,expected){
      await page.goto(base+'?subject=ob&view=list&filter='+filter);
      await card(expected[0]).waitFor();
      assert.deepEqual(await page.locator('#list .card').evaluateAll(cards=>cards.map(c=>Number(c.dataset.no))),expected,filter);
    }

    await page.goto(base+'?subject=ob&view=single&filter=unsolved');
    await checkControls(card(1));
    await control(card(1),'exclude').tap();
    await checkControls(card(1),'exclude');
    const excluded=await record(1);
    assert.equal(excluded.self,true);
    assert.equal(excluded.ok,true);
    assert.equal(excluded.excludeWrong,true);
    assert.equal(excluded.attempts,1);
    assert.equal(excluded.wrongCount,0);
    await page.reload();
    await checkControls(card(2));
    assert.equal(await page.locator('#total').innerText(),'4');
    await card(2).locator('.choice').nth(1).tap();
    await card(2).getByRole('button',{name:'해설 보기',exact:true}).tap();
    await checkControls(card(2));
    assert.equal(await record(2),undefined,'peeking alone does not finish the question');
    await control(card(2),'include').tap();
    await checkControls(card(2),'include');
    const included=await record(2);
    assert.deepEqual(included.picked,[2]);
    assert.equal(included.gradingVersion,'review-v2');
    assert.equal(included.attempts,1);
    assert.equal(included.wrongCount,1);
    assert.equal(included.ok,false);
    assert.equal(included.self,true);
    await control(card(2),'include').tap();
    assert.deepEqual(await record(2),included,'repeated tap must not change the attempt');
    await control(card(2),'exclude').tap();
    await checkControls(card(2),'exclude');
    assert.deepEqual(await record(2),{...included,ok:true,wrongCount:0,excludeWrong:true});
    await control(card(2),'include').tap();
    assert.deepEqual(await record(2),included,'changing back restores the original decision');
    await page.reload();
    await checkControls(card(3));
    assert.equal(await page.locator('#total').innerText(),'3');
    await control(card(3),'exclude').tap();
    await page.locator('#next').tap();
    await checkControls(card(4));
    assert.equal(await page.locator('#total').innerText(),'3');
    await page.locator('#prev').tap();
    await checkControls(card(3),'exclude');
    await page.locator('#next').tap();
    await checkControls(card(4));
    await control(card(4),'exclude').tap();
    await checkControls(card(4),'exclude');

    await list('all',[1,2,3,4,5]);
    await checkControls(card(1),'exclude');
    await checkControls(card(2),'include');
    await card(2).getByRole('button',{name:'다시 풀기',exact:true}).tap();
    await checkControls(card(2));
    await control(card(2),'include').tap();
    assert.equal((await record(2)).attempts,2);
    assert.equal((await record(2)).wrongCount,2);
    await list('wrong',[2]);
    await list('twice',[2]);
    await list('unsolved',[5]);
    assert.equal(await card(5).locator('[data-notebook]').count(),0);
    await card(5).locator('.choice').nth(1).tap();
    await card(5).locator('.result.ok').waitFor();
    assert.equal(await card(5).locator('.result').textContent(),'정답');
    assert.equal((await record(5)).ok,true);
    assert.equal((await record(5)).attempts,1);
    assert.equal(await card(5).locator('[data-notebook]').count(),0);
    await page.reload();
    await page.locator('#empty').waitFor();
    assert.equal(await page.locator('#list .card').count(),0);

    // In a review list, position 1 is question 2. Restore both missed
    // attempts without changing the other four stored answers.
    await list('twice',[2]);
    const beforeRange=await record(2);
    if(await page.locator('#studyControls').isHidden())await page.locator('#toggleBar').tap();
    await page.locator('#openStudiedRange').tap();
    await page.locator('#studiedTo').fill('2');
    assert.ok(await page.locator('#studiedApply').isDisabled());
    await page.locator('#studiedTo').fill('1');
    assert.match(await page.locator('#studiedPreview').innerText(),/오답노트/);
    await page.locator('#studiedApply').tap();
    await page.locator('#empty').waitFor();
    assert.equal((await record(2)).ok,true);
    assert.equal((await record(2)).wrongCount,2);
    assert.equal((await record(2)).gradingVersion,'review-v2');
    assert.equal((await record(1)).studiedAt,undefined);
    await page.locator('#studiedNotice button').tap();
    await card(2).waitFor();
    assert.deepEqual(await record(2),beforeRange);
    await page.locator('#toggleBar').tap();
    console.log('Verified list position, wrong notebook exclusion, empty state and exact undo.');

    // Use the original bad import to exercise the browser's offline path, not
    // a pre-corrected fixture. An old option-2 attempt stays in local history.
    const raw=require('node:fs').readFileSync('data.js','utf8');
    const actual=JSON.parse(raw.replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
    const pm=actual.subjects.find(s=>s.id==='pm');
    bank.subjects=[{id:'pm',title:pm.title,items:pm.items.filter(q=>q.no==='78')}];
    await page.evaluate(()=>{
      const progress=JSON.parse(localStorage.getItem('dapchigi.progress.v1'));
      progress.pm={'78':{picked:[2],ok:true,attempts:1}};
      localStorage.setItem('dapchigi.progress.v1',JSON.stringify(progress));
    });
    await page.goto(base+'?subject=pm&view=list&filter=all');
    const written=page.locator('#list .card[data-sid="pm"][data-no="78"]');
    await checkControls(written);
    assert.equal(await written.locator('.choice').count(),0);
    assert.equal(await written.locator('.stem-table tr').count(),4);
    assert.equal(await written.locator('.stem-table td').count(),12);
    assert.match(await written.innerText(),/주관식/);
    assert.doesNotMatch(await written.innerText(),/RR\s*=|답 2|②|= 2/);
    await written.getByRole('button',{name:'해설 보기',exact:true}).tap();
    const solution=written.locator('.explain .source-explanation').first();
    await solution.scrollIntoViewIfNeeded();
    await solution.waitFor({state:'visible'});
    assert.match(await solution.textContent(),/답 2[\s\S]*\(30\/1,500\) ÷ \(20\/2,000\) = 2/);
    const writtenRecord=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).pm['78']);
    assert.deepEqual(await writtenRecord(),{picked:[2],ok:true,attempts:1});
    await control(written,'exclude').scrollIntoViewIfNeeded();
    await control(written,'exclude').tap();
    assert.equal((await writtenRecord()).self,true);
    assert.equal((await writtenRecord()).attempts,2);
    assert.deepEqual(errors,[]);
    console.log('Manual notebook decisions, retries, unsolved queue, reload and automatic grading passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
