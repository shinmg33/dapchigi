'use strict';
// Run only against tools/dev.py and Firebase emulators for demo-dapchigi.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc,deleteDoc}=require('firebase/firestore');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
assert.equal(new URL(base).hostname,'127.0.0.1');

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{
    host:'127.0.0.1',port:8080,rules:fs.readFileSync('firestore.rules','utf8')}});
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[],uid='bankeditor'+Date.now();
  try{
    let accountId;
    const auth=async active=>env.withSecurityRulesDisabled(async c=>{
      const ref=doc(c.firestore(),'admins/'+accountId);
      if(active)await setDoc(ref,{active:true});else await deleteDoc(ref);
    });
    const p=await browser.newPage({serviceWorkers:'block'});
    p.setDefaultTimeout(18000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',
      body:'window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};'}));
    const inject="auth.languageCode = 'ko';auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',8080);";
    await p.route('**/content-client.js',r=>r.fulfill({contentType:'application/javascript',
      body:fs.readFileSync('content-client.js','utf8').replace("auth.languageCode = 'ko';",inject)}));
    await p.goto(base+'admin.html');
    await p.waitForFunction(()=>window.SCHContent?.auth?.emulatorConfig);
    assert.equal(await p.locator('#bankNav').isVisible(),false);
    await p.evaluate(async uid=>{
      if(!firebase.auth().emulatorConfig)throw Error('Require local auth emulator');
      const token=JSON.stringify({sub:uid,email:uid+'@example.test',email_verified:true});
      await firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token));
    },uid);
    await p.waitForFunction(()=>window.SCHContent.state.user);
    assert.equal(await p.locator('#bankNav').isVisible(),false);
    accountId=await p.evaluate(()=>SCHContent.state.user.uid);
    await auth(true);
    await p.waitForFunction(()=>SCHContent.state.admin);
    const checkNav=async()=>{
      const nav=p.locator('#bankNav');await nav.waitFor();
      for(const width of [320,390,820,1440]){
        await p.setViewportSize({width,height:860});
        assert.equal(await nav.locator('a').count(),3);
        assert(await nav.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().right<=innerWidth+1));
      }
    };
    await checkNav();
    await p.locator('#bankNav a[data-task=bank]').click();
    await p.locator('#results button').first().waitFor();
    await checkNav();
    await p.locator('#bankNav a[data-task=exams]').click();
    assert(await p.locator('#list').isHidden());
    assert.equal(await p.locator('#bankNav [aria-current]').innerText(),'시험지 검토·등록');
    await p.locator('#bankNav a[data-task=bank]').click();
    assert.equal(await p.locator('#audit').innerText(),'문항집 전체 검사');
    await p.locator('#audit').click();
    await p.locator('#banner.ok').waitFor();
    await p.locator('#search').fill('pm~78');
    await p.locator('[data-key="pm~78"]').click();
    for(const width of [320,820,1440]){
      await p.setViewportSize({width,height:840});
      for(const id of ['editQuestion','previewTab','editInfo','editAnswer']){
        await p.locator('#editJump').selectOption(id);
        assert(await p.evaluate(id=>document.activeElement.id===id&&document.documentElement.scrollWidth<=innerWidth+1,id),width+' '+id);
      }
    }
    await p.locator('#reason').fill('Web review only');
    await p.locator('#explanation').fill('Staged text '+uid);
    await p.locator('#verify').click();await p.locator('#save').click();
    await p.locator('#commit').click();
    const draft=p.locator('.draft').first();
    await draft.waitFor();
    assert.equal(await p.evaluate(()=>SCHContent.corrections.has('pm~78')),false);
    const download=p.waitForEvent('download');
    await draft.getByRole('button',{name:'내려받기'}).click();
    const file=await download;
    const bytes=fs.readFileSync(await file.path());
    const record=JSON.parse(bytes);
    assert.equal(record.id,'pm~78');assert.equal(record.fields.explanation,'Staged text '+uid);
    await p.locator('#proposal').setInputFiles({name:'test.schq',mimeType:'application/octet-stream',buffer:bytes});
    await p.locator('#edit').waitFor();
    assert.equal(await p.locator('#explanation').inputValue(),record.fields.explanation);
    await auth(false);
    await p.locator('#workspace').waitFor({state:'hidden'});
    assert.equal(await p.locator('#explanation').inputValue(),'');
    assert.deepEqual(errors,[]);
    console.log('Private admin access, Firebase draft save, download, form import and role loss passed.');
  }finally{await browser.close();await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
