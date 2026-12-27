'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
assert.equal(new URL(base).hostname,'127.0.0.1');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[];
  try{
    const p=await browser.newPage({viewport:{width:390,height:740},serviceWorkers:'block',reducedMotion:'reduce'});
    await p.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errors.push(e.message));
    const receive=detail=>p.evaluate(detail=>window.dispatchEvent(new CustomEvent('dapchigi:remote',{detail})),detail);
    const note={notes:{eye:{'pdf-0001':'other device'}}};
    const away={preferences:{app:{subject:'eye',filter:'all',view:'single'},position:{eye:'pdf-0001'}}};
    await p.goto(base+'?subject=an&question=pdf-0013&view=single&filter=unsolved');
    const active=p.locator('#qpdf-0013');
    await active.locator('.choice').first().click();
    const address=p.url();
    await receive({...note,...away});
    assert.equal(p.url(),address);
    assert.equal(await active.locator('.choice.selected').count(),1);
    await receive({progress:{an:{'pdf-0013':{picked:[1,3],ok:false,attempts:1,wrongCount:1}}},...away});
    assert.equal(await active.locator('.choice.selected').count(),1);
    assert.equal(await active.locator('.result,.explain').count(),0);
    await active.locator('.memo-btn').click();
    const input=active.locator('textarea[name=questionMemo]');
    await input.fill('문항 풀이 중');
    await input.evaluate(n=>n.setSelectionRange(1,4));
    await receive({...away,notes:{eye:{'pdf-0001':'extra'},an:{'pdf-0013':'문항 풀이 중'}}});
    assert.deepEqual(await input.evaluate(n=>[document.activeElement===n,n.selectionStart,n.selectionEnd]),[true,1,4]);
    await input.press('Tab');
    assert.equal(p.url(),address);
    await p.locator('#next').click();
    assert.notEqual(p.url(),address);
    await p.locator('#prev').click();
    assert.equal(await active.count(),0,'completed question leaves the unsolved route on move');
    await p.goto(base+'?subject=ns&view=single&question=242&filter=all');
    for(const width of [320,390,820,1440]){
      await p.setViewportSize({width,height:650});
      await p.evaluate(()=>document.fonts.ready);
      if(!await p.locator('.explain').count())await p.getByRole('button',{name:'해설 보기',exact:true}).click();
      await p.evaluate(()=>window.scrollTo(0,510));
      const top=await p.evaluate(()=>scrollY);
      assert(top>100);
      const original=await p.locator('#q242').elementHandle();
      await receive({...away,notes:{eye:{'pdf-0001':'change'+width}}});
      assert(await original.evaluate(n=>n.isConnected));
      for(const panel of ['#toggleBar','#toggleSettings']){
        // Locator.click scrolls the sticky bar into view before pointerdown
        // in Chrome. Use the actual visible control at the current scroll.
        for(let i=0;i<2;i++){
          const r=await p.locator(panel).boundingBox();
          await p.mouse.click(r.x+r.width/2,r.y+r.height/2);
        }
        assert(Math.abs(await p.evaluate(()=>scrollY)-top)<=2,width+'px '+panel);
      }
    }
    await p.goto(base+'?subject=an&view=single&question=pdf-0001&filter=all');
    await p.locator('.choice').first().focus();
    await p.keyboard.press('Enter');
    assert(await p.locator('.result').evaluate(n=>n===document.activeElement));
    await p.goto(base+'?subject=lm&view=list&filter=all&query=');
    const hold=p.locator('#qlm3-pdf-0001');
    await hold.evaluate(n=>n.scrollIntoView({block:'center'}));
    const before=await hold.elementHandle();
    await receive({bookmarks:{lm3:{'pdf-0001':true}},notes:{lm4:{'pdf-0001':'memo'}}});
    assert(await before.evaluate(n=>n.isConnected));
    assert.equal(await hold.locator('.bookmark-btn').getAttribute('aria-pressed'),'true');
    const pos=await hold.evaluate(n=>n.getBoundingClientRect().top);
    await receive({progress:{lm2:{'pdf-0001':{picked:[3],ok:true,attempts:1}}}});
    assert(await before.evaluate(n=>n.isConnected));
    assert(await p.locator('#qlm2-pdf-0001 .result').count());
    const delta=await hold.evaluate(n=>n.getBoundingClientRect().top)-pos;
    assert(Math.abs(delta)<3,'current list card moved '+delta);
    await p.locator('#toggleBar').click();
    await p.locator('#search').evaluate(n=>{
      n.dispatchEvent(new CompositionEvent('compositionstart'));
      n.value='혈';n.dispatchEvent(new InputEvent('input',{isComposing:true}));
    });
    assert(await before.evaluate(n=>n.isConnected));
    await p.locator('#search').evaluate(n=>{
      n.value='혈액';n.dispatchEvent(new CompositionEvent('compositionend'));n.dispatchEvent(new InputEvent('input'));
    });
    assert.equal(new URL(p.url()).searchParams.get('query'),'혈액');
    await p.evaluate(()=>localStorage.setItem('dapchigi.sync.owner','test-other'));
    await receive({preferences:{app:{subject:'an',view:'single'}}});
    assert.equal(await p.locator('.memo-box,.result,.selected').count(),0);
    assert(await p.locator('#resumeRemote').isHidden());
    assert.deepEqual(errors,[]);
    console.log('Protected drafts, routes, focus and scroll, incremental list, Korean input and account isolation passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
