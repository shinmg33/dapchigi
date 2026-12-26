// Isolated browser test. Serve app sources and substitute only the Firestore/auth boundary.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const key='student~ob~115';

function fixture(){
  const dbState=window.fake={rows:{},watchers:[],writes:[],counts:[]};
  const {rows,watchers,writes,counts}=dbState;
  window.addEventListener('sch:review-queue',e=>counts.push(e.detail));
  const stamp=t=>({t,toDate:()=>new Date(t),isEqual:v=>v?.t===t});
  let clock=Date.UTC(2026,11,18,0,0,0);
  const now=()=>stamp(++clock);
  const auth={currentUser:null,onAuthStateChanged(cb){this.login=cb;}};
  const snapshot=(name,row)=>({id:name.split('/').at(-1),exists:!!row,data:()=>row,metadata:{}});
  function subscribe(name,args){
    const [cb,err]=typeof args[0]==='function'?args:args.slice(1);
    const watcher={name,cb,err,on:true};watchers.push(watcher);
    return ()=>{watcher.on=false;};
  }
  const list=(name,field,values)=>Object.entries(rows)
    .filter(([p,r])=>p.startsWith(name+'/')&&values.includes(r[field])).map(([p,r])=>snapshot(p,r));
  const db={
    doc:name=>({name,get:async()=>snapshot(name,rows[name]),onSnapshot:(...args)=>subscribe(name,args),
      collection:sub=>({doc:id=>db.doc(name+'/'+sub+'/'+id)})}),
    collection:name=>({
      onSnapshot:(...args)=>subscribe(name,args),
      where(field,op,value){
        if(name==='reportReviews'&&(field!=='state'||op!=='=='||value!=='pending'))throw Error('Wrong filter');
        return {onSnapshot:(...args)=>subscribe(name,args),orderBy(){return this;},limit(){return this;},
          async get(){const docs=list(name,field,value);return {docs,size:docs.length};}};
      }
    }),
    async runTransaction(fn){
      const tx={get:async ref=>snapshot(ref.name,rows[ref.name]),set(ref,fields){
        rows[ref.name]=fields;writes.push({name:ref.name,fields});
      },update(ref,fields){
        rows[ref.name]={...rows[ref.name],...fields};writes.push({name:ref.name,fields});
      }};
      await fn(tx);dbState.sync();
    }
  };
  const app={auth:()=>auth,firestore:()=>db};
  window.DAPCHIGI_CLOUD={projectId:'demo-sandbox'};
  window.firebase={apps:[],initializeApp:()=>app,firestore:{FieldValue:{serverTimestamp:now}}};
  dbState.seed=(id,body='.')=>{
    const [uid,sid,no]=id.split('~'),lastSubmittedAt=now(),updatedAt=now();
    rows['reports/'+id]={uid,sid,no,category:'해설',message:body,status:'reviewing',moderatorNote:'',
      automation:{phase:'decision'},lastSubmittedAt,updatedAt};
    rows['reportReviews/'+id]={sid,no,lastSubmittedAt,updatedAt,state:'pending',
      question:'어느 부분을 다시 검토할까요?',reason:'원문과 해설에서 수정할 근거를 찾지 못했습니다.',proposal:'원문을 유지합니다.'};
  };
  const stream=(name,metadata={})=>name==='reportReviews'?
    {docs:list(name,'state',['pending']),metadata}:{...snapshot(name,rows[name]),metadata};
  dbState.sync=(metadata={})=>{
    for(const w of watchers)if(w.on&&(w.name==='reportReviews'||w.name.startsWith('reports/')))w.cb(stream(w.name,metadata));
  };
  dbState.login=(uid,admin)=>{
    auth.currentUser=uid?{uid,emailVerified:true}:null;auth.login(auth.currentUser);
    if(uid)dbState.role(admin);
  };
  dbState.role=admin=>{
    for(const w of watchers)if(w.on&&w.name.startsWith('admins/'))w.cb(snapshot(w.name,{active:admin}));
  };
  dbState.late=()=>watchers.filter(w=>!w.on&&w.name==='reportReviews').forEach(w=>w.cb(stream(w.name)));
}

async function exercise(browser){
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const errors=[],network=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    const script=body=>route.fulfill({contentType:'application/javascript',body});
    if(url.origin!=='https://demo.invalid'){network.push(url.origin);return route.abort();}
    if(file==='question-bank.js')return script('window.DAPCHIGI='+JSON.stringify({subjects:[{id:'ob',title:'산과',items:[
      {no:115,source:'산과 본시험',stem:'가상 문항',answer:[1],choices:['가','나'],originalAnswerText:'첫 번째 보기'}]}]}));
    if(file==='vendor/firebase.js')return script('('+fixture.toString()+')();');
    if(['usage.js','cloud-config.js','study-assets.js'].includes(file))return script('');
    if(['admin.html','admin.js','content-client.js','content-core.js','subject-groups.js','content.css',
        'style.css','icons/library.svg','assets/fonts/PretendardVariable.woff2'].includes(file))
      return route.fulfill({path:path.join(root,file)});
    return route.abort();
  });
  await page.goto('https://demo.invalid/admin.html#reviewQueue');
  const list=page.locator('#reviewList'),card=list.locator('.review-card').first(),field=card.locator('textarea');
  const button=name=>card.getByRole('button',{name,exact:true});
  await page.evaluate(id=>{
    fake.seed(id,'<img src=x onerror="window.exposed=true">.');
    fake.login('reader',false);fake.sync();
  },key);
  assert(await page.locator('#reviewQueue').isHidden());
  assert.equal(await page.evaluate(()=>fake.watchers.some(w=>w.name==='reportReviews')),false);
  await page.evaluate(()=>{fake.login('owner',true);fake.sync({fromCache:true});fake.sync({hasPendingWrites:true});});
  assert.equal(await list.locator('article').count(),0);
  await page.evaluate(()=>fake.sync());
  assert.equal(await list.locator('img').count(),0);
  assert.match(await card.innerText(),/<img src=x/);
  assert.deepEqual(await page.evaluate(()=>fake.counts.at(-1)),{count:1});
  await button('문항 직접 편집').click();
  assert.match(await page.locator('#editorTitle').textContent(),/115번/);
  const send=page.locator('#publishCorrection');
  const edit=async()=>{
    await page.locator('#editExplanation').fill('  수정 제안  ');
    await page.locator('#editReason').fill('원문과 비교했습니다.');
  };
  assert.equal(await send.textContent(),'제보자에게 수정안 보내기');
  assert.equal(await page.locator('#reportEditMessage img').count(),0);
  await edit();
  await page.evaluate(async()=>{
    fake.rows['corrections/ob~115']={enabled:true,revision:1,basis:await SCHContent.getHash('ob~115'),
      explanation:'이전 정정',reason:'기존',answerMode:'keep',references:[],answers:[]};
  });
  await send.click();
  assert.match(await page.locator('#editorStatus').innerText(),/정정 내용이 바뀌었습니다/);
  assert.equal(await page.evaluate(()=>fake.writes.length),0);
  page.once('dialog',d=>d.accept());
  await page.locator('#reloadCorrection').click();
  assert.equal(await send.textContent(),'제보자에게 수정안 보내기');
  assert(await page.locator('#withdrawCorrection').isHidden());
  await edit();await send.click();
  await page.waitForFunction(()=>document.getElementById('editorStatus').textContent.includes('전달을 요청'));
  assert(await send.isDisabled());
  const manualDraft=await page.evaluate(()=>fake.writes[0]);
  assert.equal(manualDraft.name,'reportDrafts/'+key);
  assert.deepEqual(Object.keys(manualDraft.fields).sort(),
    ['actor','draft','expectedRevision','lastSubmittedAt','no','sid','state','updatedAt']);
  assert.equal(manualDraft.fields.expectedRevision,1);
  assert.equal(manualDraft.fields.state,'requested');
  assert.equal(manualDraft.fields.actor,'owner');
  assert.equal(manualDraft.fields.draft.explanation,'수정 제안');
  await page.locator('#reloadCorrection').click();
  await send.click();
  assert.match(await page.locator('#editorStatus').innerText(),/이미 요청/);
  assert.deepEqual(await page.evaluate(()=>fake.writes.map(w=>w.name)),['reportDrafts/'+key]);
  // Reset the isolated draft test, leaving the original pending report for the decision tests.
  await page.evaluate(id=>{delete fake.rows['reportDrafts/'+id];fake.writes.length=0;},key);
  await button('지시 후 재검토').click();
  assert(await button('재검토 요청하기').isDisabled());
  await field.fill('비공개 지시');
  await button('수정 없이 안내').click();
  assert.doesNotMatch(await field.inputValue(),/비공개/);
  await field.fill('수정 근거를 찾지 못했습니다.');
  await button('지시 후 재검토').click();
  assert.equal(await field.inputValue(),'비공개 지시');
  await page.evaluate(()=>{fake.seed('second~ob~115');fake.sync();});
  assert.deepEqual(await page.evaluate(()=>fake.counts.at(-1)),{count:2});
  assert.equal(await field.inputValue(),'비공개 지시');
  for(const width of [320,390,800,900,1365]){
    await page.setViewportSize({width,height:850});
    await page.emulateMedia({colorScheme:width===800?'dark':'light'});
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#reviewQueue,.review-card,.review-actions')]
      .filter(el=>el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1)
      .map(el=>el.id||el.className)),[],String(width));
    if(process.env.SCH_REVIEW_SHOTS&&[390,1365].includes(width))
      await card.screenshot({path:path.join(root,'work','review-card-'+width+'.png')});
  }
  await page.context().setOffline(true);
  await page.waitForFunction(()=>document.querySelector('#reviewList [type=submit]').disabled);
  await page.context().setOffline(false);
  await button('재검토 요청하기').click();
  await page.waitForFunction(()=>fake.writes.length===1&&fake.counts.at(-1)?.count===1);
  const first=await page.evaluate(()=>fake.writes[0]);
  assert.equal(first.name,'reportReviews/'+key);
  assert.deepEqual(Object.keys(first.fields).sort(),['action','actor','instruction','state','updatedAt']);
  assert.equal(first.fields.instruction,'비공개 지시');
  assert.equal(first.fields.action,'retry');
  assert.equal(first.fields.actor,'owner');
  assert.equal(first.fields.state,'requested');
  await button('수정 없이 안내').click();
  await field.fill('수정할 부분이 확인되지 않았습니다.');
  await button('안내 요청하기').click();
  assert.deepEqual(await page.evaluate(()=>fake.writes.map(w=>w.fields.action)),['retry','dismiss']);
  assert.equal(await page.evaluate(()=>fake.writes[1].fields.instruction),'수정할 부분이 확인되지 않았습니다.');
  assert.equal(await list.locator('article').count(),0);
  // An earlier snapshot cannot publish a decision for a later submission.
  await page.evaluate(id=>{fake.seed(id);fake.sync();fake.seed(id,'다시 보낸 제보');},key);
  await button('수정 없이 안내').click();
  await button('안내 요청하기').click();
  await card.getByText(/이미 처리/).waitFor();
  assert.equal(await page.evaluate(()=>fake.writes.length),2);
  await page.evaluate(id=>{fake.sync();fake.rows['reports/'+id].status='resolved';fake.sync();},key);
  assert.equal(await list.locator('article').count(),0);
  await page.evaluate(id=>{fake.seed(id);fake.sync();fake.role(false);fake.late();},key);
  assert.equal(await list.innerText(),'');
  assert.equal(await page.locator('#reportEditMessage').textContent(),'');
  assert(await page.locator('#adminWorkspace').isHidden());
  assert.deepEqual(await page.evaluate(()=>fake.counts.at(-1)),{count:0});
  assert.equal(await page.evaluate(()=>fake.watchers.some(w=>w.on&&w.name.startsWith('report'))),false);
  await page.evaluate(()=>{fake.login('other',true);fake.late();});
  assert.equal(await list.locator('article').count(),0);
  await page.evaluate(()=>{fake.sync();fake.watchers.find(w=>w.on&&w.name==='reportReviews').err(Error('offline'));});
  await page.locator('#reviewReconnect').click();
  await page.evaluate(()=>fake.sync());
  assert.equal(await card.locator('textarea').inputValue(),'');
  // The existing moderation workflow is independent and remains usable.
  const manual=page.locator('.admin-report').filter({hasText:'제보자 ID student'}).first();
  await manual.getByRole('button',{name:/115번/}).click();
  assert.equal(await send.textContent(),'제보자에게 수정안 보내기');
  assert(await page.locator('#withdrawCorrection').isHidden());
  await edit();await page.evaluate(id=>fake.seed(id),key);await send.click();
  assert.match(await page.locator('#editorStatus').innerText(),/제보가 변경/);
  assert.equal(await page.evaluate(()=>fake.writes.length),2);
  await page.evaluate(id=>{fake.rows['reports/'+id].automation.phase='approval';fake.sync();},key);
  await page.locator('#refreshReports').click();
  page.once('dialog',d=>d.accept());
  await manual.getByRole('button',{name:/115번/}).click();
  assert(await send.isDisabled());
  assert.match(await page.locator('#correctionHelp').innerText(),/제보자가 수정안을 확인/);
  await page.evaluate(id=>{fake.seed(id);fake.sync();},key);
  await page.locator('#refreshReports').click();
  await manual.locator('select').selectOption('resolved');
  await manual.locator('textarea').fill('직접 처리했습니다.');
  await manual.getByRole('button',{name:'답변 보내고 완료'}).click();
  assert.equal(await page.evaluate(()=>fake.writes.at(-1).name),'reports/'+key);
  assert.equal(await list.locator('article').count(),0);
  await page.locator('#adminResults button').first().click();
  assert.equal(await send.textContent(),'정정 내용 게시');
  assert(await page.locator('#withdrawCorrection').isVisible());
  await edit();await send.click();
  await page.waitForFunction(()=>document.getElementById('editorStatus').textContent.includes('게시했습니다'));
  assert.deepEqual(await page.evaluate(()=>fake.writes.slice(-2).map(w=>w.name)),
    ['corrections/ob~115','corrections/ob~115/history/2']);
  await page.evaluate(()=>{fake.login(null,false);fake.late();});
  assert(await page.locator('#reviewQueue').isHidden());
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{await exercise(browser);console.log('Administrator decisions passed: private drafts, queue updates, action checks, resubmission, role changes, manual replies.');}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
