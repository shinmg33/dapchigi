const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {items}=require('../content/intake/cs-2025-3.json');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
const compact=text=>text.replace(/\s/g,'');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    for (const width of [360,1280]) {
      const page=await browser.newPage({viewport:{width,height:960},serviceWorkers:'block',colorScheme:width===360?'dark':'light'});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
      await page.addInitScript(()=>{
        localStorage.setItem('dapchigi.notice.an-2026-2','true');
        localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'cs',view:'single',floatingAnswers:false}));
      });
      page.setDefaultTimeout(11000);
      const open=async n=>{
        const no='cs-2025-3-'+n;
        await page.goto(base+'?subject=cs&question='+no+'&year=2025&yearMode=exact&grade=3&filter=all&view=single',{waitUntil:'domcontentloaded'});
        const card=page.locator('article[data-sid="cs"][data-no="'+no+'"]');
        await card.locator('button.choice').first().waitFor();
        return card;
      };
      const notice=page.locator('#examNotice');
      await open(18);
      await notice.waitFor();
      assert.match(await notice.innerText(),/흉부외과가 업데이트됐습니다/);
      assert.match(await notice.innerText(),/2025학년도 본3 18·19번 추가/);
      assert.match(await notice.locator('time').innerText(),/^\d{4}\.\d\d\.\d\d \d\d:\d\d KST$/);
      assert.match(await notice.locator('time').getAttribute('datetime'),/\+09:00$/);
      if(process.env.SCH_CAPTURE)await page.screenshot({path:'work/notice'+width+'.png'});
      await page.reload();
      await notice.getByRole('button',{name:'확인',exact:true}).click();
      await notice.waitFor({state:'hidden'});
      for(const [i,n] of [18,19].entries()){
        const q=items[i],card=await open(n),options=card.locator('button.choice');
        assert.equal(await notice.isVisible(),false);
        assert.equal(await page.locator('#total').innerText(),'15');
        assert.equal(await card.locator('.explain,.correct').count(),0);
        assert.equal(compact(await card.locator('.stem-zone').first().innerText()),compact(q.stem));
        assert.deepEqual((await options.locator('.choice-content').allTextContents()).map(compact),q.choices.map(compact));
        const art=card.locator('.question-figures img');
        assert.equal(await art.count(),n===18?1:0);
        if(n===18)await art.evaluate(img=>img.decode());
        if(process.env.SCH_CAPTURE)await card.screenshot({path:'work/q'+n+'-'+width+'.png'});
        await options.nth([1,3][i]).click();
        await card.locator('.explain').waitFor();
        assert.equal(await card.evaluate(el=>el.classList.contains('done-ok')),true);
        assert.equal(await card.locator('.choice.correct').count(),1);
        assert.equal(compact(await card.locator('.source-explanation').first().innerText()),compact(q.learnerExplanation));
        assert.equal(await card.locator('.answer-line').count(),1);
        assert.equal(await card.getByRole('button',{name:'문제 오류 제보',exact:true}).count(),1);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await card.getByRole('button',{name:'다시 풀기',exact:true}).click();
        await options.first().click();
        await card.locator('.done-bad, .explain').first().waitFor();
        assert.equal(await card.evaluate(el=>el.classList.contains('done-bad')),true);
      }
      assert.deepEqual(errors,[]);
      console.log('CS 2025 grade 3, both items and notice passed',width);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
