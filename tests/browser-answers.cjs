const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8768/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
 const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base+'?subject=eye'); await p.locator('#toggleBar').click();
 for(const [sid,no,answer] of [['eye','pdf-0005',[4]],['eye','pdf-0104',[1]],['lm2','pdf-0051',[3]],['an','pdf-0261',[2]],['lm4','pdf-0031',[2]],['os','pdf-0315',[2]],['og','494',[5]],['uro','102',[5]],['su','20',[5,7,8]]]){
   await p.selectOption('#subject',sid);
   const position=await p.evaluate(({sid,no})=>window.DAPCHIGI.subjects.find(s=>s.id===sid).items.findIndex(i=>String(i.no)===no)+1,{sid,no});
   await p.locator('#jump').fill(String(position));await p.locator('#jump').press('Tab');
   assert.equal(await p.locator('.answer-resolution').count(),0,'resolution does not reveal answer before grading');
   for(const n of answer)await p.locator('.choice').nth(n-1).click();
   if(answer.length>1)await p.getByRole('button',{name:/^채점/}).click();
   assert.equal(await p.locator('.result').innerText(),'정답',`${sid}:${no}`);
   assert.equal(await p.locator('.answer-resolution').count(),1);
   assert.equal(await p.getByRole('button',{name:'맞혔어요',exact:true}).count(),0);
   if(sid==='eye'&&no==='pdf-0005'){
     await p.locator('#toggleBar').click();await p.screenshot({path:path.resolve('work/eye-answer-fixed.png'),fullPage:true});await p.locator('#toggleBar').click();
   }
 }
 assert.deepEqual(errors,[]);console.log('Answer UI passed: screenshot question 4, newer revisions, embedded question isolation, choice recovery, true multiple selection, no pre-answer disclosure.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
