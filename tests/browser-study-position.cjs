// The badge, explanation and position must follow the displayed card, not the subject totals.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,colorScheme:'dark',serviceWorkers:'block',reducedMotion:'reduce'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
    p.setDefaultTimeout(12000);
    async function open(params){
      await p.goto(base+'?section=&query=&filter=all&'+params);
      await p.locator('#list .card').first().waitFor();
      await p.evaluate(()=>document.fonts.ready);
    }
    const bar=p.locator('#scopeProgress');
    async function checkPager(){
      const [pos,total]=await p.evaluate(()=>[+document.querySelector('#jump').value,+document.querySelector('#total').textContent]);
      assert.deepEqual(await bar.evaluate(n=>[n.value,n.max,n.getAttribute('aria-valuetext')]),[pos,total,total+'문제 중 '+pos+'번째']);
      return total;
    }
    const history=p.locator('.meta .exam-history summary').first();
    const color=()=>history.evaluate(n=>getComputedStyle(n).backgroundColor);
    const section=p.locator('.explain .answer-section');
    const toggle=name=>p.getByRole('button',{name,exact:true}).first().click();
    await open('subject=uro&question=241&view=single&year=2025&yearMode=exact&grade=3');
    const three=await color();
    assert.match(await history.innerText(),/2025년 3학년 15번\s*3회 기출/);
    assert.doesNotMatch(await p.locator('#list').innerText(),/요로돌 치료/);
    for(const width of [320,390,820,1365]){
      await p.setViewportSize({width,height:850});
      for(const expanded of [false,true]){
        const data=await p.locator('#q241 .meta').evaluate(meta=>{
          const boxes=['.no','summary','.badge.a'].map(s=>meta.querySelector(s).getBoundingClientRect());
          return [meta.scrollWidth<=meta.clientWidth+1,boxes.every(r=>Math.abs(r.height-boxes[0].height)<1),
            boxes[1].right>boxes[2].left||Math.abs(boxes[1].y-boxes[2].y)<1];
        });
        assert.deepEqual(data,[true,true,true],width+'px, expanded '+expanded);
        await history.click();
        if(!expanded)assert.equal(await p.locator('.exam-history li:visible').count(),3);
      }
    }
    await toggle('해설 보기');
    assert.match(await section.innerText(),/요로돌 치료/);
    await toggle('해설 닫기');
    assert.equal(await section.count(),0);
    await p.locator('#q241 .choice').first().click();
    assert.match(await section.innerText(),/요로돌 치료/);
    await toggle('다시 풀기');
    assert.equal(await section.count(),0);
    await open('subject=pedi&question=138&view=single&year=2022&yearMode=exact&grade=2');
    assert.match(await history.innerText(),/2회 기출/);
    const two=await color();
    await open('subject=uro&question=324&view=single&year=2022&yearMode=exact&grade=2');
    assert.equal(await history.count(),0,'a filter does not turn a single source into a repeated exam');
    assert.notEqual(three,two);
    await open('subject=uro&view=single&year=2024&yearMode=since&grade=');
    const total=await checkPager();
    assert(total>2&&total<393);
    const stats=await p.locator('#stats').innerText();
    for(const i of [1,Math.ceil(total/2),total]){
      await p.locator('#jump').evaluate((n,i)=>{n.value=i;n.dispatchEvent(new Event('change'));},i);
      await checkPager();
      assert.equal(await bar.evaluate(n=>n.position),i/total);
      assert.equal(await p.locator('#stats').innerText(),stats);
    }
    await p.locator('#prev').click();
    assert.equal(await bar.evaluate(n=>n.value),total-1);
    await p.locator('#next').click();
    assert.equal(await bar.evaluate(n=>n.position),1);
    console.log('Filtered questions',total,'bar reaches 100% on last question',stats);
    await open('subject=uro&view=list&year=2024&yearMode=since&grade=');
    await p.waitForFunction(()=>!document.querySelector('#list').hasAttribute('aria-busy'));
    assert.equal(await p.locator('#list .section-title').count(),0);
    const cards=p.locator('#list .card'),size=await cards.count();
    assert.deepEqual(await bar.evaluate(n=>[n.value,n.max]),[1,size]);
    await cards.nth(4).evaluate(n=>n.scrollIntoView({block:'start'}));
    await p.waitForFunction(()=>document.querySelector('#scopeProgress').value===5);
    await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    await p.waitForFunction(()=>document.querySelector('#scopeProgress').position===1);
    await p.goto(base+'?subject=uro&view=single&query=no-such-sch-question-xyz');
    await p.locator('#empty').waitFor();
    assert.deepEqual(await bar.evaluate(n=>[n.value,n.max]),[0,1]);
    assert.deepEqual(errors,[]);
    console.log('Exam alignment, frequency, hidden sections, filtered position, list scroll and empty results passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
