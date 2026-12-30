'use strict';
// Run against tools/dev.py. All study records are confined to a fresh browser context.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
assert.equal(new URL(base).hostname,'127.0.0.1');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,view] of [[390,'single'],[1440,'list']]){
      const p=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.addInitScript(()=>{
        if(localStorage.getItem('dapchigi.prefs.v1'))return;
        const miss={ok:false,picked:[1],attempts:2,wrongCount:2};
        localStorage.setItem('dapchigi.progress.v1',JSON.stringify({em:{1:miss},os:{'pdf-0001':miss}}));
        localStorage.setItem('dapchigi.bookmarks.v1',JSON.stringify({pedi:{1:true}}));
      });
      const params=new URLSearchParams({subject:'os',section:'정형외과학',view,filter:'unsolved',
        year:'2026',yearMode:'exact',grade:'2',sort:'qnum',query:'골'});
      if(view==='single')params.set('question','pdf-0065');
      await p.goto(base+'?'+params);
      const target=p.locator('#list [data-sid="os"][data-no="pdf-0065"].card');
      await target.waitFor();
      const collection=kind=>p.locator('[data-collection="'+kind+'"]');
      const stored=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.prefs.v1')));
      const before=p.url();
      if(view==='list'){
        assert.ok(await p.locator('#list .card').count()>4);
        await p.evaluate(()=>document.fonts.ready);
        await target.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
        // Offscreen rows use content-visibility; wait for real card heights.
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
        await target.evaluate(n=>window.scrollTo({top:scrollY+n.getBoundingClientRect().top-70,behavior:'instant'}));
        assert.ok(await p.evaluate(()=>scrollY>0));
      }
      const top=await target.evaluate(n=>n.getBoundingClientRect().top);
      // Playwright's locator.click would scroll the sticky button before the tap.
      const button=await p.locator('#toggleBar').boundingBox();
      await p.mouse.click(button.x+button.width/2,button.y+button.height/2);
      await collection('wrong').click();
      assert.equal(await collection('wrong').getAttribute('aria-pressed'),'true');
      assert.equal(await p.locator('#total').innerText(),'2');
      await p.click('#closeControls');
      await p.selectOption('#reviewSubject','os');
      await p.locator('.dismiss-wrong-btn').click();
      await p.click('#toggleBar');
      if(view==='list'){
        await collection('twice').click();
        await collection('saved').click();
        await p.reload();
        assert.equal(await collection('saved').getAttribute('aria-pressed'),'true');
        await collection('saved').click();
      }else await collection('wrong').click();
      await p.click('#closeControls');
      await target.waitFor();
      assert.equal(p.url(),before);
      assert.equal(await collection('wrong').getAttribute('aria-pressed'),'false');
      assert.equal(await p.locator('[data-filter="unsolved"]').getAttribute('aria-pressed'),'true');
      const prefs=await stored();
      for(const [name,value]of params)if(name!=='question')assert.equal(prefs[name],value,name);
      assert.equal(prefs.scopeAll,false);
      if(view==='single')assert.equal(prefs.pos.os,'pdf-0065');
      else await p.waitForFunction(top=>Math.abs(document.getElementById('qpdf-0065').getBoundingClientRect().top-top)<4,top);
      assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).os['pdf-0001'].excludeWrong),true);
      assert.equal(await p.evaluate(()=>!!history.state?.collectionReturn),false);
      await p.click('#toggleBar');
      await collection('ink').click();
      assert.equal(await p.locator('#list .card').count(),0);
      await collection('ink').click();
      assert.equal(p.url(),before);
      if(view==='single'){
        await p.click('#closeControls');
        await p.click('#next');
        const next=p.url();
        await p.click('#prev');
        await target.locator('.choice').first().click();
        await p.click('#toggleBar');
        await collection('wrong').click();
        await collection('wrong').click();
        assert.equal(p.url(),next,'continue after a just-graded question');
        // A review opened directly, without this tab's return route, must also be escapable.
        await p.goto(base+'?subject=em&view=single&filter=wrong&scopeAll=true');
        await collection('wrong').click();
        assert.equal((await stored()).filter,'unsolved');
        assert.equal((await stored()).scopeAll,false);
      }
      assert.deepEqual(errors,[]);
      await p.close();
    }
    console.log('Collection return passed: mobile, desktop, live attempts, scoped review, switching, reload and empty shelf.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
