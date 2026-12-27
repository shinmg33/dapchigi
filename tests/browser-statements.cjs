const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {viewId}=require('../subject-groups.js');
const {display}=require('../proofreading.js');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
global.window={};
require('../question-bank.js');
require('../study-tools.js');
const bank=window.DAPCHIGI;
const {statementBlocks}=window.SCHStudyTools;
const qs=new Map(bank.subjects.flatMap(s=>s.items.map(q=>[s.id+':'+q.no,q])));
const layouts=new Map([...qs].map(([key,q])=>[key,statementBlocks(q.stem,key)]).filter(([,b])=>b));

const subjects=bank.subjects.map(s=>({...s,items:s.items.filter(q=>layouts.has(s.id+':'+q.no))}));
const views=new Set(subjects.filter(s=>s.items.length).map(s=>viewId(s.id)));
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:320,height:720},serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5500);
  await page.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
  await page.route('**/question-bank.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI='+JSON.stringify({...bank,subjects,count:layouts.size})+';'}));
  const q=qs.get('ob:115'),word='정맥 수액',start=q.stem.indexOf(word);
  assert.ok(start>0);
  const hl={zone:Object.hasOwn(q.priorReading||{},'stem')?'audit-stem':'stem',start,end:start+word.length,color:'green'};
  await page.addInitScript(h=>localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({ob:{115:[h]}})),hl);
  await page.goto(base+'?subject=ob&view=list');
  await page.locator('.statement-box').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('.card[data-no="115"] .statement-text mark.hl').allTextContents().then(a=>a.join('')),word);
  const found=new Set();
  // Answer fragments are intentionally hidden in an ordinary list. Exercise
  // their searchable cards too, keeping the same checks for every layout.
  const cases=Array.from(views,sid=>({sid,query:''}));
  for(const s of subjects)for(const q of s.items)if(q.answerFragment){
    cases.push({sid:viewId(s.id),query:q.stem.slice(0,24)});
  }
  for(const target of cases){
   const cards=await page.evaluate(({sid,query})=>{
    const select=document.querySelector('#subject');
    if(select.value!==sid){
     select.value=sid;
     select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    const search=document.querySelector('#search');
    if(search.value!==query){
      search.value=query;
      search.dispatchEvent(new Event('input',{bubbles:true}));
    }
    return Array.from(document.querySelectorAll('.card[data-sid]'),card=>{
      const area=card.querySelector('.stem-zone');
      // Use the original text offsets used by highlights, not the additional
      // MathML and visual text produced by the formula renderer.
      const walker=SCHMath.walker(area);
      let text='';
      for(let node=walker.nextNode();node;node=walker.nextNode())text+=node.data;
      return {key:card.dataset.sid+':'+card.dataset.no,text,
        count:area.querySelectorAll('.statement-line').length,
        buttons:area.querySelectorAll('.eliminate-btn').length,
        overflow:[...area.querySelectorAll('.statement-box,.statement-text')].some(n=>n.scrollWidth>n.clientWidth+1)};
    });
   },target);
   for(const c of cards){
     found.add(c.key);
     assert.equal(c.count,layouts.get(c.key).flatMap(p=>p.rows||[]).length,c.key);
     assert.equal(c.buttons,0,c.key);
     assert.equal(c.text,display(qs.get(c.key)).stem.replaceAll(' / ',''),c.key);
     assert.equal(c.overflow,false,c.key);
   }
  }
  assert.deepEqual(found,new Set(layouts.keys()));
  assert.deepEqual(errors,[]);
  console.log(found.size,'statement sets with original offsets and no overflow at 320px');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
