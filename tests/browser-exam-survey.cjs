'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
// Isolate the UI test from real sign-in, data and usage statistics.
function substitute(){
  const user={uid:'learner',emailVerified:true},records={};
  window.answers=records;
  let observe;
  const auth={
    currentUser:null,
    onAuthStateChanged(fn){observe=fn;return fn(null);},
    signInWithPopup(){return window.switchTo(user);}
  };
  window.switchTo=who=>{auth.currentUser=who;return observe(who);};
  let writes=0;
  const db={ref(name){
    if(name!=='examSurvey2026')throw Error('wrong destination');
    return {child:id=>({
      child:field=>({get:async()=>({exists:()=>!!records[id]?.[field]})}),
      set:async value=>{
        window.attemptCount=++writes;
        if(window.failWrite||records[id])throw Error('denied');
        await new Promise(resolve=>setTimeout(resolve,120));
        records[id]=value;
      }
    })};
  }};
  window.mockCloud={databaseURL:'https://example.invalid'};
  window.mockFirebase={apps:[{}],auth:Object.assign(()=>auth,{GoogleAuthProvider:class{setCustomParameters(){}}}),
    database:Object.assign(()=>db,{ServerValue:{TIMESTAMP:5}})};
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [360,1280]){
      const page=await browser.newPage({viewport:{width,height:width===360?760:900},serviceWorkers:'block',colorScheme:width===360?'dark':'light'});
      const errors=[];
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
      page.setDefaultTimeout(10000);
      await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
      await page.route('**/exam-survey.js*',async r=>{
        const res=await r.fetch();
        await r.fulfill({contentType:'application/javascript',body:
          '('+substitute.toString()+')();((firebase)=>{const old=window.DAPCHIGI_CLOUD;window.DAPCHIGI_CLOUD=window.mockCloud;\n'+
          (await res.text())+'\nwindow.DAPCHIGI_CLOUD=old;})(window.mockFirebase);'});
      });
      await page.goto(base,{waitUntil:'domcontentloaded'});
      const modal=page.locator('#examSurvey'), send=modal.locator('#surveySend');
      await modal.waitFor();
      assert.equal(await modal.locator('textarea').count(),2);
      assert.equal(await modal.locator('h2').innerText(),'시험 수고하셨습니다!');
      assert.ok(await modal.evaluate(n=>n.clientWidth>=n.scrollWidth-1));
      if(process.env.SCH_CAPTURE)await page.screenshot({path:'work/survey-'+width+'.png'});
      await page.keyboard.press('Escape');
      await modal.waitFor({state:'hidden'});
      await page.reload({waitUntil:'domcontentloaded'});
      assert.equal(await modal.isVisible(),false);
      await page.locator('#openAccount').click();
      await page.locator('#surveyOpen').click();
      await send.click();
      assert.equal(await send.innerText(),'제출하기');
      await send.click();
      assert.match(await modal.locator('#surveyFeedback').innerText(),/한 문항/);
      await page.locator('#surveyFeature').fill('  검색\n개선  ');
      await page.evaluate(()=>{window.failWrite=true;});
      await send.click();
      await modal.locator('#surveyFeedback[data-error]').waitFor();
      assert.equal(await modal.locator('#surveyFeature').inputValue(),'  검색\n개선  ');
      await page.evaluate(()=>{window.failWrite=false;});
      await send.click();
      await page.evaluate(()=>document.querySelector('#examSurveyForm').requestSubmit());
      await modal.locator('#surveyThanks').waitFor();
      assert.deepEqual(await page.evaluate(()=>window.answers.learner),{feature:'검색\n개선',inconvenience:'',submittedAt:5});
      assert.equal(await page.evaluate(()=>window.attemptCount),2);
      await page.locator('#surveyFinish').click();
      assert.equal(await page.locator('#surveyOpen').isVisible(),false);
      await page.locator('#closeAccount').click();
      await page.evaluate(()=>window.switchTo({uid:'other',emailVerified:true}));
      await modal.waitFor();
      assert.equal(await modal.locator('#surveyFeature').inputValue(),'');
      await modal.locator('#surveyInconvenience').fill('작은 버튼');
      await page.evaluate(()=>{localStorage.removeItem('dapchigi.survey.exam2026.learner');return window.switchTo({uid:'learner',emailVerified:true});});
      assert.equal(await modal.isVisible(),false);
      assert.equal(await page.locator('#surveyOpen').isVisible(),false);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('Survey visibility, login, validation, deduplication and account separation passed',width);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

