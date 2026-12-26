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
  // Separate storage so the new attempt cannot alter the concept walkthrough.
  const quiz=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  quiz.on('pageerror',e=>errors.push(e.message));
  quiz.setDefaultTimeout(12000);
  await quiz.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
  await quiz.goto(base+'?subject=ob&question=461&view=single&filter=all&year=');
  const ob=quiz.locator('#q461'), options=ob.locator('.choices .choice'), submit=ob.locator('.letter-submit');
  await submit.waitFor();
  assert.deepEqual(await options.locator('.num').allTextContents(),['가','나','다','라']);
  assert.equal(await ob.locator('.source-diagram,.answer-line').count(),0);
  await options.nth(2).click();
  assert.equal(await submit.isDisabled(),true);
  await options.first().click();
  assert.equal(await submit.isEnabled(),true);
  await ob.locator('.choices [data-eliminate="1"]').click();
  assert.equal(await submit.isDisabled(),true);
  await ob.locator('.choices [data-eliminate="1"]').click();
  await options.first().click();
  await submit.click();
  await quiz.locator('#q461.done-ok').waitFor();
  assert.equal(await ob.locator('.answer-line').textContent(),'정답: 가, 다');
  const flow=ob.locator('.source-diagram img');
  await flow.scrollIntoViewIfNeeded();
  await flow.evaluate(img=>img.decode());
  assert.match(await flow.getAttribute('alt'),/기도 확보.*항고혈압제.*분만/);
  assert.equal(await ob.locator('.source-explanation').innerText().then(t=>t.includes('|  |')),false);
  assert.equal(await quiz.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await ob.locator('.actions button').filter({hasText:'다시 풀기'}).click();
  await options.nth(1).click();
  await options.nth(2).click();
  await submit.click();
  await quiz.locator('#q461.done-bad').waitFor();
  await quiz.goto(base+'?subject=ob&question=328&view=single&filter=all&year=');
  const all=quiz.locator('#q328');
  await all.locator('.letter-submit').waitFor();
  assert.doesNotMatch(await all.locator('.letter-guide').innerText(),/4개/);
  await all.locator('.choices .choice').first().click();
  await all.locator('.choices .choice').nth(1).click();
  await all.locator('.letter-submit').click();
  await quiz.locator('#q328.done-bad').waitFor();
  await quiz.close();
  console.log('Verified Korean choices, elimination, retry, grading and inline source diagram.');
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
  const reveal=async no=>{
    await openItem('subject=pm&question='+no+'&year=');
    const target=page.locator('#q'+no);
    if(!await target.locator('.answer-line').count())await target.getByRole('button',{name:'해설 보기',exact:true}).click();
    return target.locator('.explain');
  };
  await openItem('subject=pm&question=123&year=');
  assert.equal(await page.locator('#q123 .stem-zone .katex').count(),2);
  await openItem('subject=pm&question=32&year=');
  assert.equal(await page.locator('#q32 .choice-content:has(.katex)').count(),5);
  assert.equal(await page.locator('#q32 .choice-content .katex').count(),10);
  const fractions=await reveal(871);
  assert.equal(await fractions.locator('.source-explanation .mfrac').count(),4);
  assert.equal(await fractions.locator('.sch-invalid').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(await fractions.locator('.source-explanation').first().evaluate(host=>{
    const walker=SCHMath.walker(host),q=SCHContent.originals.get('pm~871');
    let s='',n;
    while((n=walker.nextNode()))s+=n.nodeValue;
    return s.trim()===SCHContentCore.explanationOf(q);
  }),true);
  for(const [no,num,idx] of [[879,8,0],[880,9,1]]){
    const solution=await reveal(no),img=solution.locator('.annotated-artwork img').nth(idx);
    await img.scrollIntoViewIfNeeded();
    assert.match(await img.getAttribute('src'),new RegExp('pm-11/p000'+num+'[.]webp'));
    assert.ok(await img.evaluate(async el=>{
      await el.decode();
      const outer=el.parentElement.getBoundingClientRect(),full=el.getBoundingClientRect();
      return outer.width>160&&full.width>outer.width&&full.height>outer.height;
    }));
  }
  console.log('Verified PM 871 Korean fractions and distinct marked page crops for 879 and 880.');
  await openItem('subject=an&question=pdf-0053&year=');
  const svri=page.locator('#list .card').first();
  if(!await svri.locator('.answer-line').count())await svri.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.ok(await svri.locator('.source-explanation .mfrac').count()>=2);
  assert.equal(await page.evaluate(()=>{
    const q=SCHContent.originals.get('derm~261');
    return SCHFigure.distinct(q,true,q.images_a).length===q.images_a.length-1;
  }),true);
  await openItem('subject=su&question=416&year=');
  const surgery416=page.locator('#list .card[data-sid="su"][data-no="416"]');
  assert.match((await surgery416.locator('.stem-zone').innerText()).trim(),/무엇인가\?$/);
  assert.equal(await surgery416.locator('.choice').count(),5);
  await page.evaluate(()=>{
    const q=window.SCHContent.originals.get('su~416');
    const tag=q.importBasis[0].slice(q.stem.length).trim();
    if(!tag||[q.stem,q.source,q.originalQuestionText,q.searchText].some(s=>s?.includes(tag)))
      throw Error('Unclean question text');
    const data=JSON.parse(localStorage.getItem('dapchigi.highlights.v1')||'{}');
    const original=window.SCHContent.originals.get('su~26').importBasis[0].replaceAll(' / ','');
    const start=original.indexOf('WBC 19,500');
    data.su={...data.su,26:[{zone:'stem',start,end:start+10,color:'yellow'}]};
    localStorage.setItem('dapchigi.highlights.v1',JSON.stringify(data));
  });
  await openItem('subject=su&question=26&year=');
  assert.equal(await page.locator('#q26 .stem-zone mark.hl').allTextContents().then(a=>a.join('')),'WBC 19,500');
  await openItem('subject=pm&question=915&year=');
  const pm915=await page.locator('#q915 .stem-zone').innerText();
  assert.doesNotMatch(pm915,/해\s*설\s*자/);
  assert.match(pm915,/A 지역과 B 지역/);
  console.log('Verified clean question bylines, editable source, lab highlights and retained table on mobile.');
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
  assert.equal(await page.locator('#total').innerText(),'102');
  assert.equal(await page.locator('#list .card').first().getAttribute('data-sid'),'path');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('Verified the 2013 O/X, 2014 MCQ, independent answers and both campus routes.');
  await openItem('subject=pm&question=607&year=');
  const links=page.locator('#q607 .same-exams');
  await links.locator('summary').click();
  assert.match(await links.innerText(),/251번/);
  assert.doesNotMatch(await links.innerText(),/632번/);
  const lastChoice=page.locator('#q607 .choice').nth(4);
  assert.match(await lastChoice.innerText(),/흉막석회화 정도/);
  assert.doesNotMatch(await lastChoice.innerText(),/답\s*4|Ref\.|수업자료/);
  await openItem('subject=pm&question=622&year=');
  const correctKey=page.locator('#q622');
  assert.equal(await correctKey.locator('.choice').count(),5);
  await correctKey.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await correctKey.locator('.answer-line').innerText(),/④/);
  assert.match(await correctKey.locator('.explain').innerText(),/답 4/);
  assert.equal(await correctKey.locator('.admin-correction').count(),0);
  console.log('Verified PM 607 reference hidden and PM 622 graded as option four.');
  await openItem('subject=pm&question=625&year=2023&yearMode=exact');
  assert.match(await page.locator('#q625 .same-exams summary').innerText(),/2022.*2023/);
  assert.doesNotMatch(await page.locator('#q625').innerText(),/학습 조건 밖/);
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
  assert.equal(await page.locator('#total').innerText(),'1008');
  await openItem('subject=su&question=616-1&year=');
  assert.match(await page.locator('#list .card .stem-zone').innerText(),/FAP/);
  console.log('Verified PM exam 9 image and independent surgery questions 616-1 and 898-1.');
  await openItem('subject=derm&question=119-1&year=2013&yearMode=exact');
  const sharedCard=page.locator('#list .card[data-no="119-1"]');
  assert.match(await sharedCard.locator('.stem-zone').innerText(),/Methacholine/i);
  assert.equal(await sharedCard.locator('.choice').count(),9);
  await openItem('subject=eye&question=pdf-0440-2&year=');
  const eyeCard=page.locator('#list .card[data-no="pdf-0440-2"]');
  assert.match(await eyeCard.locator('.stem-zone').innerText(),/안구 파열/);
  assert.equal(await eyeCard.locator('.choice').count(),5);
  console.log('Verified restored dermatology R5 and untimed ophthalmology question.');
  await openItem('subject=pedi&question=769&year=');
  const heart=page.locator('#q769');
  await heart.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await heart.locator('.explain').innerText(),/18-25[\s\S]*RVH, RBBB[\s\S]*심혈관 질환/);
  assert.doesNotMatch(await heart.locator('.explain').textContent(),/AI 생성답변/);
  const film=heart.locator('.explain img[alt="769번 해설 이미지"]').first();
  await film.scrollIntoViewIfNeeded();
  await film.evaluate(img=>img.decode());
  await openItem('subject=pedi&question=782&year=2023&yearMode=exact');
  const follow=page.locator('#q782');
  assert.match(await follow.locator('.choice').nth(2).innerText(),/경과 관찰/);
  await follow.locator('.choice').nth(2).click();
  await follow.locator('.result.ok').waitFor();
  if(!await follow.locator('.answer-line').count())await follow.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await follow.locator('.answer-line').innerText(),/③/);
  assert.equal(await follow.locator('.answer-resolution').count(),0);
  assert.match(await follow.locator('.explain').innerText(),/답: ③ 경과관찰/);
  console.log('Verified pedi 769 complete printed explanation and image, and pedi 782 option three scored correct.');
  {
    const oldSort=await page.locator('#sort').inputValue();
    await openItem('subject=ps&year=2022&yearMode=exact&sort=qnum');
    const total=async()=>Number(await page.locator('#total').innerText());
    const at=async n=>{
      await page.locator('#jump').evaluate((el,n)=>{el.value=String(n);el.dispatchEvent(new Event('change',{bubbles:true}));},n);
      return page.locator('#list .card[data-sid="ps"]').getAttribute('data-no');
    };
    const range=async()=>{
      if(await page.locator('#studyControls').isHidden())await page.locator('#toggleBar').click();
      await page.locator('#openStudiedRange').click();
      await page.locator('#studiedRange').waitFor();
    };
    const records=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).ps||{});
    const count=await total(),ids=[await at(2),await at(3)],next=await at(4);
    assert.notDeepEqual(ids,['2','3']);
    await range();
    await page.locator('#studiedFrom').fill('3');
    await page.locator('#studiedTo').fill('2');
    assert.ok(await page.locator('#studiedApply').isDisabled());
    await page.locator('#studiedFrom').fill('2');
    await page.locator('#studiedTo').fill('3');
    assert.match(await page.locator('#studiedPreview').innerText(),/2\s*문제/);
    await page.locator('#studiedApply').click();
    assert.equal(await total(),count-2);
    await page.reload();
    await page.locator('#list .card').waitFor();
    const saved=await records();
    assert.deepEqual(Object.keys(saved).sort(),[...ids].sort());
    for(const no of ids){assert.equal(saved[no].ok,true);assert.ok(saved[no].studiedAt>0);assert.deepEqual(saved[no].picked,[]);}
    assert.equal(await total(),count-2);
    assert.equal(await at(2),next);
    await range();
    const history=page.locator('#studiedHistory');
    if(!await history.evaluate(el=>el.open))await history.locator('summary').click();
    await history.locator('[data-restore-range]').click();
    assert.equal(await total(),count);
    assert.deepEqual(await records(),{});
    assert.deepEqual([await at(2),await at(3)],ids);
    await page.locator('#sort').selectOption(oldSort);
    await page.locator('#toggleBar').click();
    console.log('Verified filtered position range, saved progress, reload and restore on mobile.');
  }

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
  assert.equal(await solution.locator('[data-source-kind=answer]').count(),0);
  assert.equal(await solution.locator('.full-source').count(),1);
  assert.match(await solution.locator('.report-credit').innerText(),/편집테스트/);
  await showCorrection('key');
  assert.match(await solution.locator('.answer-line').innerText(),/채점 제외/);
  assert.equal(await solution.locator('.admin-correction').count(),0);
  assert.doesNotMatch(await solution.textContent(),/정답 변경|정정 전 해설·원문 확인/);
  assert.equal(await solution.locator('.source-explanation').count(),1);
  assert.ok(await solution.locator('.source-explanation').isVisible());
  assert.match(await solution.locator('.source-explanation').innerText(),/혈압 저하/);
  await showCorrection('explanation');
  assert.match(await solution.locator('.admin-correction').innerText(),/새 해설/);
  assert.equal(await solution.locator('details > summary').filter({hasText:'정정 전 해설·원문 확인'}).count(),1);
  assert.match(await solution.locator('.related-source-explanation .source-explanation').first().textContent(),/혈압 저하/);
  console.log('Verified OB 271 choice-only, grading-only and explanation edits with preserved highlights and credit.');
  // A newly assigned answer must not put the only explanation behind a disclosure.
  // Use isolated local corrections, never write to the published question bank.
  await page.evaluate(async()=>{
    const C=SCHContentCore,docs=[];
    for(const [id,key] of [['pm~928-1',3],['pedi~481-2',5]]){
      const q=SCHContent.originals.get(id);
      docs.push({sid:q.sid,no:q.no,enabled:true,revision:1,editorName:'편집테스트',
        basis:await C.basis(q),...C.normalize({answerMode:'replace',answers:[key],
          explanation:C.explanationOf(q),reason:'커뮤니티 직접 수정',references:[]},q.choices.length)});
    }
    localStorage.setItem('sch.content.corrections.v1.local',JSON.stringify(docs));
  });
  for(const [sid,no,letter] of [['pm','928-1','③'],['pedi','481-2','⑤']]){
    await openItem('subject='+sid+'&question='+no+'&year=');
    await page.waitForFunction(id=>SCHContent.corrections.has(id),sid+'~'+no);
    const card=page.locator('#q'+no),exp=card.locator('.explain');
    await card.getByRole('button',{name:'해설 보기',exact:true}).click();
    await exp.locator('.report-credit').waitFor();
    assert.equal(await exp.locator('.answer-line').innerText(),'정답: '+letter);
    assert.equal(await exp.locator('.admin-correction,.answer-resolution').count(),0);
    assert.doesNotMatch(await exp.textContent(),/정답 변경|정정 전 해설·원문 확인|커뮤니티 직접 수정/);
    const body=exp.locator('.source-explanation').first();
    assert.ok(await body.isVisible());
    if(sid==='pm'){
      assert.equal(await exp.locator('.source-explanation').count(),1);
      assert.match(await body.innerText(),/보팔 사고에서 유출된 물질/);
    }else assert.ok(await exp.locator('.review-caution').first().isVisible());
  }
  console.log('Verified assigned answer on PM 928-1 and changed answer on PEDI 481-2 with visible original explanations.');
  const marked=await reveal(879);
  assert.equal(await marked.locator('summary').filter({hasText:/표시 전 그림 보기|해설 원문 펼치기/}).count(),0);
  await marked.locator('.full-source summary').first().click();
  assert.equal(await marked.locator('input[name=sourcePage]').first().inputValue(),'8');
  await marked.getByRole('button',{name:'다음 페이지',exact:true}).first().click();
  assert.equal(await marked.locator('input[name=sourcePage]').first().inputValue(),'9');
  assert.deepEqual(errors,[]);
  console.log('Verified real source cards, reading state, question navigation and KMLE notebook on mobile.');
  await require('./browser-tutor.cjs')(browser,base);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
