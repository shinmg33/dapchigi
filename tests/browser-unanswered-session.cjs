'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
assert.equal(new URL(base).hostname,'127.0.0.1');
const items=Array.from({length:50},(_,i)=>({
  no:String(i+1),section:'연습',source:'2025년 / '+(i+1)+'번',year:2025,
  choices:['가','나','다'],answer:[1],stem:'연습 '+(i+1),learnerExplanation:'해설'
}));
const bank={subjects:[{id:'ob',title:'산과학',items}]};
const concepts=[
  {id:'topic',sid:'ob',title:'중간 개념',text:'단원 도입',anchor:'24'},
  {id:'substitute',sid:'ob',title:'내용 정리',text:'원래 문항을 대신하는 카드',replaces:'24'}
];
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [390,1280]){
      const p=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(6000);
      for(const [file,key,value] of [['cloud-config','DAPCHIGI_CLOUD',null],
        ['question-bank','DAPCHIGI',bank],['reading-data','SCHReadingData',concepts]])
        await p.route('**/'+file+'.js*',route=>route.fulfill({contentType:'application/javascript',
          body:'window.'+key+'='+JSON.stringify(value)+';'}));
      const check=async(pos,total)=>assert.deepEqual(await p.evaluate(()=>[
        Number(document.querySelector('#jump').value),Number(document.querySelector('#total').textContent)
      ]),[pos,total]);
      const remote=async no=>p.evaluate(no=>{
        const sid='ob',progress=JSON.parse(localStorage.getItem('dapchigi.progress.v1'));
        progress[sid][no]={picked:[2],attempts:2,wrongCount:1,ok:false};
        window.dispatchEvent(new CustomEvent('dapchigi:remote',{detail:{progress,changes:[{sid,no,kind:'progress'}]}}));
      },no);
      await p.goto(base+'?subject=ob&filter=unsolved&view=single');
      await p.locator('#q1').waitFor();await check(1,50);
      await p.evaluate(()=>{
        for(let n=1;n<=23;n++){
          document.querySelector('#q'+n+' .choice').click();
          if(n<23)document.querySelector('#next').click();
        }
      });
      await check(23,50);
      await p.click('#next');
      await p.click('[data-concept-id=topic] [data-reading=read]');
      // A remote edit to an earlier answer must not restart the local session.
      if(width===1280)await remote('1');
      await p.click('.reading-links button');
      await p.click('[data-concept-id=substitute] [data-reading=review]');
      await check(24,50);
      await p.click('#next');
      await p.locator('#q25').waitFor();await check(25,50);
      if(width===1280)await remote('2');
      await p.click('#prev');
      await p.locator('[data-reading=review][aria-pressed=true]').waitFor();
      await p.click('#prev');
      await p.locator('[data-reading=read][aria-pressed=true]').waitFor();
      await p.click('#prev');
      await p.locator('#q23 .result.ok').waitFor();await check(23,50);
      await p.locator('#jump').evaluate(el=>{el.value='25';el.dispatchEvent(new Event('change'));});
      await p.locator('#q25').waitFor();await check(25,50);
      await p.reload();
      await p.locator('#q25').waitFor();await check(1,26);
      assert.ok(await p.locator('#prev').isDisabled());
      await p.locator('#q25 .choice').first().click();
      await p.reload();
      await p.locator('#q26').waitFor();await check(1,25);
      assert.deepEqual(errors,[]);
      await p.close();
      console.log('Unsolved route retains answers and concept steps until reload at '+width+'px.');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
