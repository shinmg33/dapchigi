const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const base=process.env.DAPCHIGI_BASE_URL||pathToFileURL(require.resolve('../index.html')).href;

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',colorScheme:'dark'});
    page.setDefaultTimeout(9000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
    await page.addInitScript(()=>{
      localStorage.setItem('dapchigi.notice.cs-2025-3','true');
      localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({view:'single',floatingAnswers:false}));
    });
    const card=page.locator('#list article.card'), source=card.locator('.source-pages[data-source-kind="question"]');
    async function open(sid,no){
      await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no,filter:'all',view:'single'}));
      await page.locator('#list article[data-sid="'+sid+'"][data-no="'+no+'"]').waitFor();
      assert.equal(await card.locator('.explain,.full-source,.choice.correct,.previous-question').count(),0);
    }
    async function expand(){
      assert.equal(await card.locator('[data-notebook]').count(),2);
      assert.equal(await card.locator('.no-choices').count(),0);
      assert.equal(await source.count(),1);
      assert.equal(await source.locator('img').count(),0,'load on demand');
      await source.locator('summary').click();
      assert.equal(await card.locator('.explain,.full-source,.choice.correct,.previous-question').count(),0);
      assert.equal(await card.locator('[data-notebook][aria-pressed=true]').count(),0);
    }

    await open('an','pdf-0016');
    const coverage=await page.evaluate(()=>{
      const manual=window.DAPCHIGI.subjects.flatMap(s=>s.items).filter(q=>q.manualReview);
      const invalid=[],mixed=[];
      for(const q of manual){
        const id=q.sid+':'+q.no;
        const preview=q.questionSourceAfterAnswer||q.sourceCombined||q.sourcePageFallback
          ? SCHStudyView.questionPreview(q):q;
        if(preview.includesSolution)mixed.push(id);
        if(q.flag&&q.imported&&(preview.includesSolution||!(preview.sourcePages?.length||preview.sourceImages?.length)))invalid.push(id);
        if(preview.sourceImages?.some(src=>q.sourceAnswerImages?.includes(src)))invalid.push(id);
        for(const {rect:[x,y,right,bottom],size:[w,h]} of preview.sourcePages||[]){
          if(!(x>=0&&y>=0&&right>x&&bottom>y&&right<=w+1&&bottom<=h+1))invalid.push(id);
        }
      }
      const unknown=SCHStudyView.questionPreview({sourceImages:['new-q-1.jpg'],originalQuestionText:'정답: ②'});
      return {manual:manual.length,mixed,invalid,unknownGuarded:unknown.includesSolution};
    });
    assert.ok(coverage.manual>0&&coverage.unknownGuarded);
    assert.deepEqual(coverage.invalid,[]);
    assert.deepEqual(coverage.mixed.sort(),['derm:142','ns:426','pm:781','pm:954','rm:52','uro:138','uro:266','uro:268']);
    assert.equal(await card.locator('.badge.flag').innerText(),'원문 답 확인');
    await expand();
    assert.equal(await source.locator('summary').innerText(),'문제 원문 펼치기');
    await source.locator('img').evaluate(img=>img.decode());
    assert.match(await source.locator('img').getAttribute('src'),/pdf-0016-q-7\.jpg$/);
    assert.doesNotMatch(await card.innerText(),/금식 시간표|원문으로 푼 뒤|^null$/m);
    await card.getByRole('button',{name:'해설 보기',exact:true}).click();
    await card.locator('.explain').waitFor();
    assert.equal(await source.count(),1);
    await card.getByRole('button',{name:'해설 닫기',exact:true}).click();
    await source.locator('img').waitFor();
    assert.equal(await card.locator('.explain').count(),0);

    // The original includes a blue explanatory paragraph under the photo.
    await open('eye','pdf-0138');
    await expand();
    const crop=source.locator('.source-clip');
    await crop.locator('img').evaluate(img=>img.decode());
    const clipped=frame=>frame.clientHeight/frame.querySelector('img').getBoundingClientRect().height<0.75
      &&getComputedStyle(frame).overflow==='hidden';
    assert.ok(await crop.evaluate(clipped));
    await crop.click();
    await page.locator('#lightbox img').evaluate(img=>img.decode());
    await page.locator('#zoomIn').click();
    assert.ok(await page.locator('#lightboxFrame').evaluate(clipped));
    await page.locator('#closeLightbox').click();
    await card.locator('[data-notebook="include"]').click();
    await card.locator('.explain').waitFor();
    assert.equal(await source.count(),1);
    await card.getByRole('button',{name:'다시 풀기',exact:true}).click();
    await crop.locator('img').evaluate(img=>img.decode());
    assert.ok(await crop.evaluate(clipped),'retry hides annotations again');

    await page.setViewportSize({width:1280,height:900});
    await open('eye','pdf-0351');
    await expand();
    assert.equal(await card.locator('.choices .choice').count(),5);
    await source.locator('img').evaluate(img=>img.decode());
    await open('ob','180');
    await expand();
    await crop.locator('img').evaluate(img=>img.decode());
    assert.ok(await crop.evaluate(clipped));
    await open('ns','426');
    assert.equal(await card.locator('.linked-question-notice a').getAttribute('href'),'?subject=ns&question=425');
    assert.equal(await source.locator('summary').innerText(),'원문 펼치기 (풀이 포함)');
    assert.equal(await source.locator('img').count(),0);
    assert.doesNotMatch(await source.innerText(),/1번과 4번|트립탄/);
    await expand();
    await source.locator('img').first().evaluate(img=>img.decode());
    await card.getByRole('button',{name:'해설 보기',exact:true}).click();
    await card.getByRole('button',{name:'해설 닫기',exact:true}).click();
    assert.equal(await source.evaluate(el=>el.open),false);
    assert.equal(await source.locator('img').count(),0);
    await open('uro','276');
    await expand();
    assert.equal(await source.locator('summary').innerText(),'문제 원문 펼치기');
    await source.locator('img').evaluate(img=>img.decode());
    await open('ns','265');
    assert.equal(await source.count(),0,'graded questions keep protected scans hidden');
    assert.deepEqual(errors,[]);
    console.log('Question sources before self-review, zoom, retry and protected scans passed.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
