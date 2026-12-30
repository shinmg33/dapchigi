const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'os',view:'single',year:'',filter:'all'})));
    const open=async n=>{
      const no='pdf-'+String(n).padStart(4,'0');
      await page.goto(base+'?subject=os&question='+no+'&view=single');
      await page.locator('.stem-zone').first().waitFor();
      assert.equal(await page.locator('.explain,.pdf-plate').count(),0);
      await page.getByRole('button',{name:'해설 보기',exact:true}).click();
      const root=page.locator('.explain');
      await root.waitFor();
      const actual=await root.locator('[data-hl-zone="explain"]').evaluate((el,no)=>{
        const q=window.DAPCHIGI.subjects.find(s=>s.id==='os').items.find(q=>q.no===no);
        const src=document.createElement('div');src.innerHTML=q.bodyHtml;
        return {same:el.textContent===src.textContent,visible:el.innerText,overflow:document.documentElement.scrollWidth>innerWidth+1};
      },no);
      assert.equal(actual.same,true,no+' highlight text');
      assert.equal(actual.overflow,false);
      assert.doesNotMatch(actual.visible,/원문 해설/);
      return actual.visible;
    };
    for(const n of [65,89,140,165,227,255,282,296,325,328]){
      const text=await open(n);
      if(n===89){assert.match(text,/subperiosteal abscess/);assert.match(text,/시행해야 한다\./);}
      if(n===140){assert.match(text,/- 80%/);assert.match(text,/⮚ 원위부/);assert.match(text,/→ 근위부/);}
      if(n===65){
        assert.match(text,/알 수 있을 뿐/);
        assert.match(text,/subtype = IA\/IB\/IC/);
        assert.doesNotMatch(text,/Multiple layer|정답: ④/);
        assert.equal(await page.locator('.pdf-plate').count(),5);
        assert.equal(await page.locator('.explain .images img').count(),0);
      }
      if(![89,140].includes(n)){
        const figures=page.locator('.pdf-plate img');
        assert.ok(await figures.count(),n+' expected verified plate');
        for(const img of await figures.all()){
          await img.scrollIntoViewIfNeeded();
          await img.evaluate(node=>node.decode());
          assert.equal(await img.evaluate(node=>node.naturalWidth),745);
        }
      }
      if(process.env.SCH_CAPTURE&&[65,89,140].includes(n))await page.locator('.explain').screenshot({path:'work/explain-'+n+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    await open(65);
    const icons=await page.evaluate(()=>{
      const host=document.createElement('p');
      host.textContent="Müller\nü 글머리\n원위부 🡪 근위부 -> 다음 ⇨ 끝 🡸 왼쪽";
      document.body.append(host);
      SCHPdfReading.symbols(host);
      const result=[host.textContent,...Array.from(host.querySelectorAll('.pdf-glyph'),g=>g.dataset.symbol)];
      host.remove();
      return result;
    });
    assert.deepEqual(icons,["Müller\nü 글머리\n원위부 🡪 근위부 -> 다음 ⇨ 끝 🡸 왼쪽",'✓','→','→','⇒','←']);
    await page.locator('.pdf-plate button').first().click();
    await page.waitForFunction(()=>document.querySelector('dialog[open],.lightbox.open,#lightbox:not([hidden])'));
    assert.deepEqual(errors,[]);
    console.log('PDF reading checks passed for 10 original questions on mobile and zoom on desktop');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
