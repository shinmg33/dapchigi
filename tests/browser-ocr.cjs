// Runs the shipped WASM and language data on a real Korean/English source page.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=new URL(process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/');
assert.equal(base.hostname,'127.0.0.1');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:930},serviceWorkers:'block'});
    p.setDefaultTimeout(14000);
    const errors=[],assets=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180));});
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base.origin||r.request().method()!=='GET'){
        errors.push('unexpected request '+u.origin);return r.abort();
      }
      if(u.pathname.includes('/vendor/ocr/'))assets.push(u.pathname);
      if(u.pathname.endsWith('/report-ui.js')){
        const source=await (await r.fetch()).text();
        return r.fulfill({contentType:'application/javascript',body:
          'window.SCHContent={...window.SCHContent,db:null,state:{user:{uid:"sample"}}};'+
          'window.SCHDiscussion.reportProfile=()=>({ready:true,name:"예시"});'+source});
      }
      return r.continue();
    });
    await p.goto(base+'?subject=os&question=pdf-0089&view=single');
    await p.locator('.report-question').first().click();
    await p.click('#reportEdit');
    await p.click('#rfSourceToggle');
    await p.click('#rfSourceAnswer');
    const before=await p.inputValue('#rfExplanation');
    await p.locator('#rfExplanation').evaluate(el=>{el.focus();el.setSelectionRange(el.value.length,el.value.length);});
    assert.equal(assets.length,0);
    const result=p.locator('.ocr-result textarea');
    async function select(){
      await p.click('#rfOcr');
      const sheet=p.locator('.rf-source-sheet img');
      await sheet.evaluate(img=>img.decode());
      await p.locator('.rf-source-view').evaluate(view=>view.scrollTop=view.scrollHeight);
      const b=await sheet.boundingBox(),pane=await p.locator('.rf-source-view').boundingBox();
      const point=(x,y)=>[b.x+x/745*b.width,b.y+y/1053*b.height];
      assert.ok(point(39,791)[1]>=pane.y);
      await p.mouse.move(...point(39,791));await p.mouse.down();
      await p.mouse.move(...point(705,914),{steps:7});await p.mouse.up();
    }
    await select();
    await p.waitForFunction(()=>!document.querySelector('.ocr-result').hidden||document.querySelector('.ocr-bar small').innerText.includes('못했'));
    assert.ok(await result.isVisible(),await p.locator('.ocr-bar').innerText());
    const text=await result.inputValue();
    assert.match(text,/소아|혈관|골막|골수염/);
    assert.match(text,/aureus|aspiration|abscess|scan|MRI/i);
    await p.getByRole('button',{name:'기존 글자 보기'}).click();
    assert.match(await result.inputValue(),/황색포도알균\(S\. aureus\)/);
    await p.getByRole('button',{name:'OCR 결과 보기'}).click();
    assert.equal(await result.inputValue(),text);
    assert.equal(await p.inputValue('#rfExplanation'),before);
    await result.fill('시험 문구');
    await p.getByRole('button',{name:'해설에 넣기'}).click();
    assert.equal(await p.inputValue('#rfExplanation'),before+'시험 문구');
    await select();
    await p.click('#rfSourceNext');
    assert.ok(!await result.isVisible());
    assert.equal(await p.inputValue('#rfExplanation'),before+'시험 문구');
    await p.setViewportSize({width:390,height:844});
    await p.click('#rfSourceAnswer');await select();await result.waitFor();
    assert.ok(await p.locator('#rfSource').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(assets.some(s=>s.endsWith('kor.traineddata')));
    await p.click('#rfOcr');
    assert.deepEqual(errors,[]);
    console.log('Local OCR on 89 OK, Korean and English, cancellation, mobile, preview, explicit insert.',text.length);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
