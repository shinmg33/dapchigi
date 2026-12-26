const {chromium}=require('playwright');
const assert=require('node:assert/strict'), path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL || 'http://127.0.0.1:8770/dapchigi/';
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},colorScheme:'dark',serviceWorkers:'block'});
    p.setDefaultTimeout(12000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
    async function open(subject,question){
      await p.goto(base+'?'+new URLSearchParams({subject,question}));
      await p.locator('#q'+question+' .stem-zone').waitFor();
      assert.equal(await p.locator('.explain').count(),0);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    const capture=async name=>{
      if(process.env.SCH_CAPTURE)await p.screenshot({path:path.join(process.env.SCH_CAPTURE,name+'.png')});
    };
    await open('ob','165');
    await p.locator('.question-figures img').evaluate(e=>e.decode());
    await p.locator('.question-figures img').evaluate(e=>e.parentElement.scrollIntoView({block:'center'}));
    await capture('restored-monitor');
    await open('ob','55');
    assert.match(await p.locator('.card').innerText(),/Quad test/);
    assert.match(await p.locator('.choice').nth(4).innerText(),/융모막/);
    await open('ns','208');
    await p.locator('.choice').nth(4).click();
    await p.locator('.result.ok').waitFor();
    assert.match(await p.locator('.source-explanation').first().innerText(),/설명이 바뀌었습니다/);
    await open('ent','63-2');
    await p.locator('.choice').nth(4).click();
    await p.locator('.result.ok').waitFor();
    await open('cs','25');
    await p.locator('.choice').nth(1).click();await p.locator('.choice').nth(3).click();
    await p.getByRole('button',{name:/채점 \(2개/}).click();
    await p.locator('.result.ok').waitFor();
    await open('ob','320');
    assert.match(await p.locator('.choice').first().innerText(),/전자간증/);
    await p.locator('.choice').nth(1).click();
    await p.locator('.result').waitFor();
    await p.locator('#toggleSettings').click();await p.locator('#openAccount').click();
    assert.equal(await p.locator('#accountSolved').innerText(),'4');
    assert.equal(await p.locator('#accountWrong').innerText(),'1');
    const available = await p.evaluate(() => window.SCHContent.questions.size);
    assert.equal(await p.locator('#accountProgress').getAttribute('max'),String(available));
    assert.equal(await p.locator('#accountCredit').innerText(),'—');
    for(const width of [320,1360]){
      await p.setViewportSize({width,height:770});
      assert(await p.locator('#accountDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      await capture('my-account-'+width);
    }
    await p.keyboard.press('Escape');
    assert(await p.locator('#accountDialog').isHidden());
    assert.deepEqual(errors,[]);
    console.log('Source crops, separate answers, multi-select, stats and guest privacy passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
