// Isolated emulator only. No production accounts or credentials.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
const project='demo-dapchigi',docs='projects/'+project+'/databases/(default)/documents';
const endpoint='http://127.0.0.1:8080/v1/'+docs;
const authUrl='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:';
async function post(url,body){
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer owner'},body:JSON.stringify(body)});
  assert.equal(res.status,200);return res.json();
}
(async()=>{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const visits=await fetch(endpoint+'/dailyUsers?pageSize=500',{headers:{Authorization:'Bearer owner'}});
  assert.equal(visits.status,200);
  const midnight=require('../usage.js').korea(Date.now());
  const baseline=((await visits.json()).documents||[]).filter(d=>Date.parse(d.fields.seenAt.timestampValue)>=midnight).length;
  const name='scale'+Date.now();
  const token=JSON.stringify({sub:name,email:name+'@example.test',email_verified:true,name});
  const {localId:uid}=await post(authUrl+'signInWithIdp?key=fake-api-key',{postBody:new URLSearchParams({id_token:token,providerId:'google.com'}).toString(),requestUri:'http://localhost',returnSecureToken:true});
  const user='users/'+uid+'/',records=user+'records/',cache=user+'studyCache/';
  const write=(key,row)=>({update:{name:docs+'/'+key,fields:Object.fromEntries(Object.entries(row).map(([k,v])=>[k,
    typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:{stringValue:v}]))}});
  const seed=Array.from({length:201},(_,i)=>{
    const no='pdf-'+String(i+1).padStart(4,'0');
    return write(records+'progress~path_cheonan1~'+no,{kind:'progress',sid:'path_cheonan1',no,clock:100,op:'seed-'+i,payload:'{"ok":true,"picked":[1]}'});
  });
  const key='notes~path_cheonan1~pdf-0001';
  const note={kind:'notes',sid:'path_cheonan1',no:'pdf-0001',clock:201,op:'old',payload:'"legacy"'};
  seed.push(write(records+key,note),write(user+'handwriting/path_cheonan1~pdf-0001',{clock:202,op:'saved',body:'{"strokes":[1]}'}));
  seed.push(write('admins/'+uid,{active:true}),write('serviceStats/firestore',{since:require('../usage.js').reset(Date.now()),asOf:Date.now(),reads:1234,writes:56,deletes:7}));
  await post(endpoint+':commit',{writes:seed});
  const browser=await chromium.launch({headless:true}),errors=[];
  const config='window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};';
  const patch="auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',8080);";
  const code=fs.readFileSync(path.join(__dirname,'../cloud-sync.js'),'utf8').replace("auth.languageCode = 'ko';","auth.languageCode = 'ko';"+patch);
  async function open(){
    const p=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:850}});
    p.setDefaultTimeout(15000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:config}));
    await p.route('**/cloud-sync.js',r=>r.fulfill({contentType:'application/javascript',body:code}));
    await p.route('**/sync-pages.js',r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(__dirname,'../sync-pages.js'),'utf8')+
      ';const restore=StudyPages.restore;StudyPages.restore=async(...a)=>{const v=await restore(...a);window.recovered=v?.rows.length||0;return v;};'}));
    await p.goto(base+'?subject=path_cheonan1&question=pdf-0001');
    await p.evaluate(async t=>{await firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(t));},token);
    await p.waitForFunction(()=>Object.keys(JSON.parse(localStorage.getItem('dapchigi.progress.v1')||'{}').path_cheonan1||{}).length===201);
    await p.waitForFunction(()=>SCHInkStore.has({sid:'path_cheonan1',no:'pdf-0001'}));
    return p;
  }
  try{
    const a=await open();
    await a.waitForFunction(async k=>(await firebase.firestore().doc(k+'index').get()).exists,cache);
    assert.equal(await a.evaluate(()=>window.recovered),0);
    const delta=write(records+key,{...note,clock:303,op:'delta',payload:'"updated"'});
    delta.updateTransforms=[{fieldPath:'syncedAt',setToServerValue:'REQUEST_TIME'}];
    await post(endpoint+':commit',{writes:[delta]});
    const b=await open();
    assert.equal(await b.evaluate(()=>window.recovered),202);
    for(const p of [a,b])await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).path_cheonan1['pdf-0001']==='updated');
    await b.evaluate(async()=>{await SCHInkStore.save({sid:'path_cheonan1',no:'pdf-0001'},'{"strokes":[1,2]}');await SCHInkStore.flush();});
    await a.waitForFunction(async()=>(await SCHInkStore.read({sid:'path_cheonan1',no:'pdf-0001'})).body==='{"strokes":[1,2]}');
    await post(endpoint+':commit',{writes:[{delete:docs+'/'+cache+'p0'}]});
    const c=await open();
    assert.equal(await c.evaluate(()=>window.recovered),0);
    assert.equal(await c.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).path_cheonan1['pdf-0001']),'updated');
    await c.waitForFunction(()=>localStorage.getItem('sch.visit.'+firebase.auth().currentUser.uid));
    await c.route('**/content-client.js',r=>r.fulfill({contentType:'application/javascript',body:
      'const app=firebase.initializeApp(window.DAPCHIGI_CLOUD),auth=app.auth(),db=app.firestore();'+patch+
      'window.SCHContent={state:{admin:false},auth,db};auth.onAuthStateChanged(u=>{SCHContent.state.admin=!!u;window.dispatchEvent(new Event("sch:content-state"))});'}));
    await c.route('**/admin.js',r=>r.fulfill({contentType:'application/javascript',body:''}));
    await c.goto(base+'admin.html');
    await c.waitForFunction(()=>document.querySelector('#usageMeters').textContent.includes('1,234'));
    assert.equal(await c.locator('#usageMeters strong').first().innerText(),(baseline+1)+'명');
    assert(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await c.evaluate(()=>firebase.auth().signOut());
    await c.waitForFunction(()=>document.querySelector('#adminUsage').hidden&&!document.querySelector('#usageMeters').textContent);
    assert.deepEqual(errors,[]);
    console.log('202 old records, 3 pages, delta + ink, damaged copy fallback, daily count, admin meters and signout verified.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
