'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [360,1280]){
      const page=await browser.newPage({viewport:{width,height:860},serviceWorkers:'block',reducedMotion:'reduce',colorScheme:width===360?'dark':'light'});
      const errors=[];
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
      page.setDefaultTimeout(7000);
      await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
      await page.addInitScript(()=>{
        localStorage.setItem('dapchigi.notice.cs-2025-3','true');
        if(localStorage.getItem('an-group-seed'))return;
        localStorage.setItem('an-group-seed','1');
        localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'an',view:'single',floatingAnswers:false}));
        localStorage.setItem('dapchigi.notes.v1',JSON.stringify({an:{'pdf-0198':'유지할 메모'}}));
        localStorage.setItem('dapchigi.progress.v1',JSON.stringify({an:{'pdf-0198':{picked:[],self:true,ok:true,attempts:1,wrongCount:0}}}));
      });
      const byNo=n=>page.locator('article[data-sid="an"][data-no="pdf-0'+n+'"]');
      await page.goto(base+'?subject=an&question=pdf-0198&filter=all&view=single&year=&grade=',{waitUntil:'domcontentloaded'});
      const first=byNo(198);
      await first.locator('.choice').first().waitFor();
      const common=await first.locator('.case-context').innerText();
      assert.match(common,/농축적혈구/);
      assert.equal(await first.locator('.blank-choice').innerText(),'④');
      assert.ok(await first.locator('.choice').nth(3).isDisabled());
      assert.equal(await first.locator('.choice').nth(4).locator('.num').innerText(),'⑤');
      assert.equal(await first.locator('.choice:enabled').count(),4);
      assert.equal(await first.locator('.flag,.no-choices,[data-notebook]').count(),0);
      await page.keyboard.press('4');
      assert.equal(await first.locator('.choice.selected').count(),0);
      if(process.env.SCH_CAPTURE)await first.screenshot({path:'work/an198-'+width+'.png'});
      await first.locator('.choice').nth(0).click();
      await first.locator('.choice').nth(2).click();
      await first.getByRole('button',{name:'채점 (2개 고르기)',exact:true}).click();
      assert.equal(await first.locator('.result').innerText(),'오답');
      await first.getByRole('button',{name:'다시 풀기',exact:true}).click();
      for(const [no,answers,next] of [[198,[3,5],195],[195,[2,4],196],[196,[5],197],[197,[4],null]]){
        const card=byNo(no),options=card.locator('button.choice');
        await options.first().waitFor();
        assert.equal(await card.locator('.case-context').innerText(),common);
        assert.equal(await card.locator('.case-variants [aria-current]').innerText(),no+'번');
        assert.equal(await card.locator('.case-variants a').count(),3);
        assert.equal((await card.locator('.stem-zone').innerText()).includes('2가지'),answers.length===2);
        assert.equal(await options.count(),5);
        assert.equal(await card.locator('.explain,.correct').count(),0);
        assert.doesNotMatch(await card.innerText(),/원문 답 확인|문제 동일|③·⑤|급성 용혈성/);
        const panel=card.locator('[data-source-kind="question"]');
        await panel.locator('summary').click();
        await panel.locator('img').evaluate(el=>el.decode());
        assert.equal(await panel.locator('img').count(),1);
        assert.equal(await card.locator('.explain').count(),0);
        await panel.locator('summary').click();
        for(const i of answers)await options.nth(i-1).click();
        if(answers.length===2)await card.getByRole('button',{name:'채점 (2개 고르기)',exact:true}).click();
        await card.locator('.explain').waitFor();
        assert.equal(await card.locator('.result').innerText(),'정답');
        assert.equal(await card.locator('.choice.correct').count(),answers.length);
        assert.equal(await card.locator('.answer-line').innerText(),'정답: '+answers.map(i=>'①②③④⑤'[i-1]).join(', '));
        assert.match(await card.locator('.source-explanation').first().innerText(),/급성 용혈성 수혈반응/);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        if(next)await card.locator('.case-variants a').filter({hasText:next+'번'}).click();
      }
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).an['pdf-0198']),'유지할 메모');
      assert.deepEqual(errors,[]);
      console.log('195–198 shared case, source, blank option and grading passed at',width);
      await page.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

