// Runs against the same isolated Firebase emulator as browser-content.cjs.
const assert=require('node:assert/strict');
const {doc,writeBatch}=require('firebase/firestore');

module.exports=async function checkQuestionIdentity({page,env,base}){
  const no='pdf-0001';
  const publish=async (p,edits,number=no)=>{
    const rows=await p.evaluate(async ({edits,no})=>Promise.all(edits.map(async ([sid,revision,answers=[]])=>{
      const key=sid+'~'+no;
      return [key,revision?{sid,no,revision,basis:await SCHContent.getHash(key),enabled:true,
        answerMode:answers.length?'replace':'keep',answers,references:[],reason:'test',explanation:'test-'+sid+'-'+revision}:null];
    })),{edits,no:number});
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore(),batch=writeBatch(db);
      for(const [key,data] of rows){
        const ref=doc(db,'corrections/'+key);
        if(data)batch.set(ref,data);else batch.delete(ref);
      }
      await batch.commit();
    });
    await p.waitForFunction(rows=>rows.every(([key,d])=>SCHContent.corrections.get(key)?.revision===d?.revision),rows);
  };
  for(const view of ['single','list']){
    const p=await page(view==='single');
    await p.goto(base+'?subject=an&view='+view+(view==='single'?'&question='+no:''));
    await p.waitForFunction(()=>SCHContent.state.connected);
    const card=p.locator('#q'+no);
    await card.waitFor();
    const original=await card.elementHandle();
    const url=p.url();
    await publish(p,[['eye',1]]);
    assert.equal(await card.getAttribute('data-sid'),'an',view+' must not display another subject');
    assert(await original.evaluate(c=>c.isConnected),'unrelated change must leave the card intact');
    assert.equal(p.url(),url);
    await card.locator('.choice').first().click();
    await card.locator('.bookmark-btn').click();
    await card.locator('.memo-btn').click();
    await card.locator('.memo-box textarea').fill('an memo');
    await publish(p,[['eye',2]]);
    await p.evaluate(()=>document.activeElement.blur());
    await p.evaluate(()=>new Promise(done=>setTimeout(done,0)));
    assert.equal(await card.getAttribute('data-sid'),'an');
    const records=await p.evaluate(()=>['progress','notes','bookmarks'].map(k=>
      JSON.parse(localStorage.getItem('dapchigi.'+k+'.v1'))));
    for(const r of records)assert.deepEqual(Object.keys(r),['an']);
    assert.deepEqual(records[0].an[no].picked,[1]);
    assert.equal(records[1].an[no],'an memo');
    assert.equal(records[2].an[no],true);
    await publish(p,[['an',1],['eye',3]]);
    assert.equal(await card.getAttribute('data-sid'),'an');
    assert.match(await card.innerText(),/test-an-1/);
    await publish(p,[['eye',null]]);
    assert.match(await card.innerText(),/test-an-1/);
    await publish(p,[['an',null]]);
    assert.doesNotMatch(await card.innerText(),/test-an-1/);
    await p.context().close();
  }
  // Three cards share the same original number in this list. Correcting one
  // must leave the floating selection and focus attached to the other.
  {
    const p=await page(true);
    await p.setViewportSize({width:360,height:520});
    await p.goto(base+'?subject=lm&view=list');
    await p.waitForFunction(()=>SCHContent.state.connected);
    const target=p.locator('#qlm2-'+no),sibling=p.locator('#qlm3-'+no);
    const previous=await sibling.elementHandle();
    await p.locator('#floatingAnswers[data-question="lm2:'+no+'"] #floatingNumbers [data-answer="3"]').click();
    const selected=await target.elementHandle();
    await publish(p,[['lm3',1]]);
    assert(await selected.evaluate(c=>c.isConnected));
    assert(await previous.evaluate(c=>!c.isConnected));
    assert.equal(await target.locator('.choice.selected').count(),1);
    await p.locator('#floatingSubmit').click();
    assert.equal(await p.evaluate(()=>document.activeElement.closest('.card')?.id),'qlm2-'+no);
    const result=await p.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')));
    assert.deepEqual(Object.keys(result),['lm2']);
    assert.deepEqual(result.lm2[no].picked,[3]);
    await publish(p,[['lm3',null]]);
    await p.context().close();
  }
  // Old subject links, the combined course and the all-subject wrong-answer
  // queue each have a display cursor that differs from the storage identity.
  for(const sid of ['lm3','path_cheonan1','eye']){
    const p=await page(true);
    const wrong=sid==='eye';
    if(wrong)await p.addInitScript(no=>localStorage.setItem('dapchigi.progress.v1',
      JSON.stringify({eye:{[no]:{ok:false,picked:[2],attempts:1,wrongCount:1}}})),no);
    await p.goto(base+'?subject='+sid+'&question='+no+'&view=single'+(wrong?'&filter=wrong&scopeAll=true':''));
    await p.waitForFunction(()=>SCHContent.state.connected);
    const card=p.locator('#list .card');
    const cursor=p.url();
    assert.equal(await card.getAttribute('data-sid'),sid);
    if(wrong)assert.equal(await card.locator('.result').count(),0);
    await publish(p,[['an',1],['lm2',1]]);
    assert.equal(await card.getAttribute('data-sid'),sid);
    assert.equal(p.url(),cursor);
    await card.locator('.choice').first().click();
    const progress=await p.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')));
    assert.deepEqual(Object.keys(progress),[sid]);
    assert.equal(progress[sid][no].attempts,wrong?2:1);
    await publish(p,[['lm2',null],['an',null]]);
    await p.context().close();
  }
  // A changed grade invalidates only the corresponding draft.
  const p=await page(true),multi='pdf-0013';
  await p.goto(base+'?subject=an&view=single&question='+multi);
  await p.waitForFunction(()=>SCHContent.state.connected);
  const card=p.locator('#list .card');
  await card.locator('.choice').first().click();
  assert.equal(await card.locator('.choice.selected').count(),1);
  await publish(p,[['eye',1,[1]]],multi);
  assert.equal(await card.locator('.choice.selected').count(),1);
  await publish(p,[['an',1,[1]]],multi);
  assert.equal(await card.locator('.choice.selected').count(),0);
  assert.equal(await card.locator('.result').count(),0);
  await publish(p,[['eye',null],['an',null]],multi);
  await p.context().close();
  console.log('Same-number corrections preserve the original subject, answers, notes and bookmarks.');
};
