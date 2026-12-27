'use strict';
// Time synchronous event handling, excluding network and the next paint.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const url=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
assert.equal(new URL(url).hostname,'127.0.0.1');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const [width,mode] of [[820,'list'],[1440,'list'],[1440,'single']]){
    const p=await browser.newPage({viewport:{width,height:1000},serviceWorkers:'block'});
    await p.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
    await p.goto(url+'?subject=pedi&view='+mode);
    await p.waitForFunction(()=>document.querySelector('#list .card')&&!document.querySelector('#list[aria-busy=true]'));
    const result=await p.evaluate(()=>{
      const cards=[...document.querySelectorAll('#list .card')],elements=document.querySelectorAll('*').length;
      const times=[];
      const observer=new MutationObserver(()=>{});
      observer.observe(document.querySelector('#list'),{childList:true,subtree:true});
      for(let i=0;i<5;i++){
        const detail={notes:{eye:{'pdf-0001':'memo-'+i}}};
        const start=performance.now();
        window.dispatchEvent(new CustomEvent('dapchigi:remote',{detail}));
        times.push(+(performance.now()-start).toFixed(1));
      }
      const replacements=observer.takeRecords().reduce((sum,r)=>sum+r.removedNodes.length,0);
      return {elements,cards:cards.length,detached:cards.filter(c=>!c.isConnected).length,replacements,
        times,median:[...times].sort((a,b)=>a-b)[2]};
    });
    console.log(width,mode,JSON.stringify(result));
    assert.equal(result.detached,0);assert.equal(result.replacements,0);
    assert.equal(await p.locator('[data-collection=saved] .collection-count').innerText(),'1');
    await p.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
