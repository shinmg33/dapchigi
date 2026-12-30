'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [360,1280]){
      const page=await browser.newPage({viewport:{width,height:860},serviceWorkers:'block',reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(9000);
      await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
      await page.addInitScript(()=>{
        localStorage.setItem('dapchigi.notice.cs-2025-3','true');
        localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({view:'single',floatingAnswers:false}));
      });
      const card=page.locator('#list article.card');
      async function open(subject,question,filters={}){
        console.log(width,subject,question);
        await page.goto(base+'?'+new URLSearchParams({subject,question,filter:'all',view:'single',year:'',grade:'',...filters}),{waitUntil:'domcontentloaded'});
        await page.locator('#list .card[data-no="'+question+'"]').waitFor();
      }
      await open('an','an-2026-2-1',{year:'2026',yearMode:'exact',grade:'2'});
      assert.equal(await card.locator('.exam-history').count(),0);
      assert.match(await card.locator('.meta').innerText(),/최근 3개년/);
      for(const [subject,no,total,key,pictures] of [
        ['an',72,4,1,4],['an',230,2,2,0],['os',139,3,1,0],['os',192,5,5,5],['os',201,5,3,5],
        ['eye',293,5,4,4],['eye',417,5,3,0]
      ]){
        await open(subject,'pdf-'+String(no).padStart(4,'0'),no===72?{year:'2018',yearMode:'exact',grade:'3'}:{});
        assert.equal(await card.locator('.flag,[data-notebook],.explain,.choice.correct,.previous-question,.question-notice').count(),0);
        if(no===72)assert.match(await card.locator('.exam-history summary').innerText(),/2회 기출/);
        const choices=card.locator('.choices .choice');
        assert.equal(await choices.count(),total);
        assert.equal(await choices.locator('.choice-media').count(),pictures);
        if(pictures){
          assert.equal(await card.locator('.images,.question-figures').count(),0);
          const frames=choices.locator('.choice-media');
          for(let i=0;i<pictures;i++){
            await frames.nth(i).scrollIntoViewIfNeeded();
            await frames.nth(i).locator('img').evaluate(img=>img.decode());
            assert.ok(await frames.nth(i).evaluate(el=>el.clientHeight>40&&el.clientHeight<=211&&getComputedStyle(el).overflow==='hidden'));
          }
          await card.locator('.choice-zoom').first().click();
          await page.locator('#lightbox img').evaluate(img=>img.decode());
          await page.locator('#zoomIn').click();
          assert.ok(await page.locator('#lightboxFrame').evaluate(el=>getComputedStyle(el).overflow==='hidden'&&el.clientHeight<el.querySelector('img').getBoundingClientRect().height*.5));
          await page.locator('#closeLightbox').click();
        }
        const source=card.locator('.source-pages[data-source-kind="question"]');
        await source.locator('summary').click();
        await source.locator('img').first().evaluate(img=>img.decode());
        assert.equal(await card.locator('.explain,.full-source').count(),0);
        if(no===293){
          assert.ok(await choices.nth(4).isDisabled());
          assert.equal(await choices.nth(4).innerText(),'⑤');
          assert.doesNotMatch(await card.innerText(),/정맥폐쇄|색소변성/);
          await page.keyboard.press('5');
          assert.equal(await card.locator('.explain').count(),0);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await choices.nth(key-1).click();
        await card.locator('.explain').waitFor();
        assert.equal(await card.locator('.answer-line').innerText(),'정답: '+'①②③④⑤'[key-1]);
        assert.equal(await card.locator('.result').innerText(),'정답');
      }
      await open('os','pdf-0225');
      assert.match(await card.locator('.case-context').innerText(),/구해면체/);
      assert.equal(await card.locator('.case-variants a').count(),2);
      assert.equal(await card.locator('.flag').innerText(),'원문 답 확인');
      await card.locator('.case-variants a').filter({hasText:'226번'}).click();
      await page.locator('#list article[data-no="pdf-0226"]').waitFor();
      assert.match(await card.locator('.stem-zone').innerText(),/틀린 것은/);
      for(const [subject,fragment,parent] of [['os','pdf-0237','pdf-0236'],['eye','pdf-0270','pdf-0269']]){
        await open(subject,fragment);
        const jump=card.getByRole('link',{name:'원래 문항으로 이동'});
        assert.equal(await jump.getAttribute('href'),'?subject='+subject+'&question='+parent);
        await jump.click();
        await page.locator('#list .card[data-no="'+parent+'"]').waitFor();
        await page.locator('#next').click();
        await page.locator('#list .card:not([data-no="'+parent+'"])').waitFor();
        assert.notEqual(await card.getAttribute('data-no'),fragment);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

