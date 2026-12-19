const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc}=require('firebase/firestore');
const base=process.env.DAPCHIGI_BASE_URL,out=process.env.SCH_CAPTURE;
let env,browser,page;
(async()=>{
 assert.equal(new URL(base).hostname,'127.0.0.1');
 env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync('firestore.rules','utf8')}});
 browser=await chromium.launch({headless:true});
 const errors=[];
 for(const admin of [true,false]){
  const kind=admin?'admin':'member';
  const p=page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,isMobile:true,deviceScaleFactor:1,colorScheme:admin?'dark':'light',serviceWorkers:'block'});
  p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};'}));
  for(const file of ['cloud-sync.js','content-client.js'])await p.route('**/'+file,r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(file,'utf8').replace("auth.languageCode = 'ko';","auth.languageCode='ko';if(!auth.emulatorConfig){auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',8080);}")}));
  await p.goto(base+'?subject=an&question=pdf-0340');await p.locator('#qpdf-0340').waitFor();
  const uid=await p.evaluate(async sub=>{
    if(!firebase.auth().emulatorConfig)throw Error('Local simulator required');
    const token=JSON.stringify({sub,email:sub+'@example.test',email_verified:true});
    return (await firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token))).user.uid;
  },kind+Date.now());
  if(admin)await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'admins/'+uid),{active:true}));
  await p.waitForFunction(a=>!!window.SCHContent.state.user&&window.SCHContent.state.admin===a,admin);
  const trigger=p.locator('#qpdf-0340 .report-question');
  await trigger.tap();const input=p.locator('#reportMessage'),send=p.locator('#reportSend');
  await p.getByRole('radio',{name:'기타',exact:true}).tap();
  await input.tap();await p.setViewportSize({width:1280,height:340});
  const body='태블릿에서 전송 확인';await input.fill(body);
  assert(await send.isDisabled());
  await p.setViewportSize({width:1280,height:800});
  await p.locator('#reportChooseName').tap();
  const name='학습자'+uid.slice(-11);
  await p.locator('#handle').fill(name);await p.locator('#handleCheck').check();
  await p.locator('#registerHandle').tap();await p.locator('#handle').waitFor({state:'hidden'});
  assert.equal(await input.inputValue(),body);
  await input.tap();await p.setViewportSize({width:1280,height:340});
  await p.waitForTimeout(160);
  const visible=await send.evaluate(b=>{const r=b.getBoundingClientRect();return r.y>=0&&r.bottom<=visualViewport.height+visualViewport.offsetTop;});
  console.log(kind,'send visible',visible);
  assert(visible,'send button should be reachable with a landscape keyboard');
  await p.screenshot({path:path.join(out,'report-'+kind+'.png')});
  await send.tap();
  await p.waitForFunction(()=>document.querySelector('#reportStatus').textContent.includes('접수'));
  await env.withSecurityRulesDisabled(async c=>{
    const saved=await getDoc(doc(c.firestore(),'reports/'+uid+'~an~pdf-0340'));
    assert.equal(saved.data().message,body);
    assert.equal(saved.data().reporterName,name);
  });
  await p.setViewportSize({width:800,height:1280});
  await p.locator('#reportDialog').waitFor({state:'hidden'});
  await trigger.tap();await p.getByRole('radio',{name:'기타',exact:true}).tap();
  assert(await send.isDisabled());assert.match(await send.textContent(),/초 후/);
  await input.fill('수정 제보');if(await send.isEnabled())await send.tap();
  await p.waitForTimeout(320);
  console.log(kind,'retry',await p.locator('#reportStatus').textContent());
  assert.equal(await input.inputValue(),'수정 제보');
  await p.locator('#reportClose').tap();await trigger.tap();assert.equal(await input.inputValue(),'수정 제보');
  if(admin){
    await p.waitForFunction(()=>!document.querySelector('#reportSend').disabled,null,{timeout:12500});
    await send.tap();await p.waitForFunction(()=>!document.querySelector('#reportMessage').value);
    await env.withSecurityRulesDisabled(async c=>{
      const saved=await getDoc(doc(c.firestore(),'reports/'+uid+'~an~pdf-0340'));
      assert.equal(saved.data().message,'수정 제보');
    });
  }
  await p.close();
 }
 assert.deepEqual(errors,[]);console.log('Tablet touch submission and preserved retry drafts passed');
})().catch(async e=>{console.error(e);await page?.screenshot({path:path.join(out,'report-failure.png')}).catch(()=>{});process.exitCode=1;}).finally(async()=>{await browser?.close();await env?.cleanup();});
