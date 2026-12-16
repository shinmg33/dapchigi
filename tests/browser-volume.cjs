// Count records in confirmed server snapshots on a synthetic, local account.
// This is a regression budget for the query, not a Firebase billing estimate.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc,writeBatch,serverTimestamp}=require('firebase/firestore');
const base=process.env.DAPCHIGI_BASE_URL;
let env,browser;
(async()=>{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync('firestore.rules','utf8')}});
  const email='volume-'+Date.now()+'@example.test',password='Testing-only-123!';
  const r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  assert.equal(r.status,200);
  const {localId:uid}=await r.json(),root='users/'+uid+'/records/';
  const row=(i,value)=>({kind:'notes',sid:'ob',no:String(i),payload:JSON.stringify(value),clock:value==='initial'?1:10,op:'rev'+i});
  await env.withSecurityRulesDisabled(async c=>{
    const db=c.firestore();
    for(let i=0;i<2000;i+=400){
      const b=writeBatch(db);
      for(let j=i;j<i+400;j++)b.set(doc(db,root+'notes~ob~'+j),row(j,'initial'));
      await b.commit();
    }
  });
  browser=await chromium.launch({headless:true});
  const p=await browser.newPage({serviceWorkers:'block'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(18000);
  await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};'}));
  for(const file of ['cloud-sync.js','content-client.js'])await p.route('**/'+file,r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(file,'utf8')
    .replace("auth.languageCode = 'ko';","auth.languageCode='ko';if(!auth.emulatorConfig){auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',8080);}")
    .replace('const first=initial;','if(initial)(window.budget??=[]).push(snapshot.size);const first=initial;')}));
  await p.goto(base);
  await p.evaluate(({email,password})=>firebase.auth().signInWithEmailAndPassword(email,password),{email,password});
  async function settled(){
    await p.waitForFunction(()=>window.budget?.length&&document.getElementById('syncStatus').textContent.includes('모든 변경'));
    return p.evaluate(()=>window.budget);
  }
  const first=await settled();
  assert.equal(first[0],2000);assert.equal(first[1],0);
  await p.reload();const reload=await settled();
  assert(Math.max(...reload)<30,'reload should not query all records');
  await p.evaluate(()=>{window.budget=[];window.dispatchEvent(new Event('sch:quota'));});
  await env.withSecurityRulesDisabled(async c=>{
    const db=c.firestore();
    await setDoc(doc(db,root+'notes~ob~110'),{...row(110,'late'),syncedAt:serverTimestamp()});
    await setDoc(doc(db,root+'notes~ob~130'),row(130,'legacy'));
  });
  const note=i=>p.evaluate(i=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).ob[i],i);
  await p.evaluate(()=>document.getElementById('syncNow').click());
  const manual=await settled();
  assert(Math.max(...manual)<30);assert.equal(await note(110),'late');
  assert.equal(await note(130),'initial');
  await p.evaluate(()=>{window.budget=[];document.getElementById('syncFull').click();});
  const full=await settled();assert(full[0]>=2000);assert.equal(await note(130),'legacy');
  assert.equal(await note(110),'late');assert.deepEqual(errors,[]);
  console.log(JSON.stringify({first,reload,manual,full}));
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await browser?.close();await env?.cleanup();});
