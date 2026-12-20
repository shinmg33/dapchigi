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
  await page.goto(base+'?subject=ob&question=428');
  await page.locator('#q428').waitFor();
  await page.locator('#year').evaluate(el=>{el.value='2021';el.dispatchEvent(new Event('change',{bubbles:true}))});
  await page.locator('#next').click();
  await page.locator('#q440').waitFor();
  await page.locator('#readingAllYears').evaluate(el=>el.click());
  await page.locator('#prev').click();
  await page.locator('[data-concept-id="src-ob-231"]').waitFor();
  await page.locator('#next').click();await page.locator('#q440').waitFor();
  await page.locator('#year').evaluate(el=>{el.value='';el.dispatchEvent(new Event('change',{bubbles:true}))});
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
  // Real bank and actual selectors, with cloud writes disabled.
  const openItem=async params=>{
    await page.goto(base+'?view=single&filter=all&section=&query=&grade=&scopeAll=false&'+params);
    await page.locator('#list .card').first().waitFor();
  };
  await openItem('subject=pm&question=424&year=2014&yearMode=exact');
  const mc=page.locator('#list .card[data-no="424"]');
  assert.equal(await mc.locator('.choice').count(),5);
  assert.match(await mc.locator('.meta').innerText(),/2014.*27번/);
  assert.doesNotMatch(await mc.innerText(),/병상|학습 조건 밖/);
  assert.equal(await mc.locator('[data-hl-zone="ch-0"]').count(),1);
  await mc.locator('.choice').nth(3).click();
  await mc.locator('.result.ok').waitFor();
  assert.equal(await mc.locator('.source-pair a').count(),1);
  await openItem('subject=pm&question=424-1&year=2013&yearMode=exact');
  const ox=page.locator('#list .card[data-no="424-1"]');
  assert.equal(await ox.locator('.ox-row').count(),5);
  assert.doesNotMatch(await ox.innerText(),/학습 조건 밖|고가 의료장비|정답 O/);
  for(const [i,v] of [...'OOXOX'].entries())await ox.getByRole('button',{name:(i+1)+'번 '+v,exact:true}).click();
  await ox.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.equal(await ox.locator('.ox-key').count(),5);
  assert.equal(await ox.locator('.source-pair a').count(),1);
  await ox.locator('[data-notebook=include]').click();
  const progress=await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).pm);
  assert.equal(progress['424'].ok,true);
  assert.equal(progress['424-1'].self,true);
  assert.deepEqual(progress['424-1'].picked,[1,3,6,7,10]);
  await openItem('subject=pathology&question=path_cheonan2-photo-017&year=');
  assert.equal(await page.locator('#subject').inputValue(),'path_cheonan');
  assert.equal(await page.locator('#list .card').first().getAttribute('data-sid'),'path_cheonan2');
  assert.equal(await page.locator('#total').innerText(),'43');
  assert.equal(await page.locator('#offlineSubject option[value=path_cheonan]').count(),1);
  assert.equal(await page.locator('#offlineSubject option[value=path_bucheon]').count(),1);
  await openItem('subject=pathology&question=path-1&year=');
  assert.equal(await page.locator('#subject').inputValue(),'path_bucheon');
  assert.equal(await page.locator('#total').innerText(),'69');
  assert.equal(await page.locator('#list .card').first().getAttribute('data-sid'),'path');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('Verified the 2013 O/X, 2014 MCQ, independent answers and both campus routes.');
  await openItem('subject=pm&question=285&year=');
  const heat=page.locator('#q285');
  assert.equal(await heat.locator('.explain img').count(),0);
  await heat.getByRole('button',{name:'해설 보기',exact:true}).click();
  const answerImage=heat.locator('.explain .source-clip img[alt*="해설 그림"]').first();
  await answerImage.scrollIntoViewIfNeeded();await answerImage.evaluate(img=>img.decode());
  assert.match(await answerImage.getAttribute('src'),/pm\/p0131\.webp/);
  assert.doesNotMatch(await heat.locator('.explain').innerText(),/추출된 원문에는 추가/);
  await openItem('subject=su&question=898-1&year=');
  assert.equal(await page.locator('#list .card .choice').count(),5);
  assert.equal(await page.locator('#list .card .question-figures img').count(),2);
  assert.equal(await page.locator('#total').innerText(),'982');
  await openItem('subject=su&question=616-1&year=');
  assert.match(await page.locator('#list .card .stem-zone').innerText(),/FAP/);
  console.log('Verified PM exam 9 image and independent surgery questions 616-1 and 898-1.');
  // Isolated offline cache. Re-selecting the same answer after a choice
  // edit must not render a second copy of the unchanged solution.
  const solution=page.locator('#q271 .explain');
  const showCorrection=async kind=>{
    await page.evaluate(async kind=>{
      const C=SCHContentCore, q=SCHContent.originals.get('ob~271');
      const draft={answerMode:'replace',answers:q.answer,explanation:C.explanationOf(q),
        reason:'커뮤니티 직접 수정',references:[]};
      if(kind==='choice'){
        draft.choices=q.choices.map((text,i)=>i===0 ? text+' (수정)' : text);
        localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({ob:{271:[
          {zone:'admin-explain-1',start:0,end:4,color:'yellow'}
        ]}}));
      }else if(kind==='key') draft.answerMode='ungraded';
      else draft.explanation='새 해설을 확인합니다.';
      const d={sid:q.sid,no:q.no,enabled:true,revision:kind==='choice'?1:2,editorName:'편집테스트',
        basis:await C.basis(q),...C.normalize(draft,q.choices.length)};
      localStorage.setItem('sch.content.corrections.v1.local',JSON.stringify([d]));
    },kind);
    await openItem('subject=ob&question=271&year=');
    await page.waitForFunction(()=>SCHContent.corrections.has('ob~271'));
    await page.locator('#q271').getByRole('button',{name:'해설 보기',exact:true}).click();
    await solution.locator('.report-credit').waitFor();
  };
  await showCorrection('choice');
  assert.match(await page.locator('#q271 .choice').first().innerText(),/수정/);
  assert.match(await solution.locator('.answer-line').innerText(),/⑤/);
  assert.equal(await solution.locator('.admin-correction').count(),0);
  assert.doesNotMatch(await solution.textContent(),/정정 전 해설·원문 확인|커뮤니티 직접 수정/);
  assert.equal(await solution.locator('.source-explanation').count(),1);
  assert.match(await solution.locator('.source-explanation').innerText(),/혈압 저하/);
  assert.equal(await solution.locator('.source-explanation mark').textContent(),'답: 5');
  assert.equal(await solution.locator('[data-source-kind=answer]').count(),1);
  assert.match(await solution.locator('.report-credit').innerText(),/편집테스트/);
  await showCorrection('key');
  assert.match(await solution.locator('.admin-correction').innerText(),/정답 변경 · ⑤ → 채점 보류/);
  assert.equal(await solution.locator('.source-explanation').count(),1);
  assert.equal(await solution.locator('.admin-correction .source-explanation').count(),0);
  await showCorrection('explanation');
  assert.match(await solution.locator('.admin-correction').innerText(),/새 해설/);
  assert.equal(await solution.locator('details > summary').filter({hasText:'정정 전 해설·원문 확인'}).count(),1);
  assert.match(await solution.locator('.related-source-explanation .source-explanation').first().textContent(),/혈압 저하/);
  console.log('Verified OB 271 choice-only, grading-only and explanation edits with preserved highlights and credit.');
  assert.deepEqual(errors,[]);
  console.log('Verified real source cards, reading state, question navigation and KMLE notebook on mobile.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
