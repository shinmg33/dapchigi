// Run a private emulator on loopback. No Firebase login, npm install or deployed rules needed.
// Requires Chrome, Playwright, Java 21+ and a cached Firestore emulator JAR.
// Override JAVA_HOME or FIRESTORE_EMULATOR_JAR if the tools are not in the default locations.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const net=require('node:net');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const host='127.0.0.1',project='demo-dapchigi';

async function verifyRules({host,port,project}){
  if(location.origin!=='http://127.0.0.1:'+port||project!=='demo-dapchigi')throw Error('Expected a private emulator');
  const checks=[];
  function ok(condition,name){
    if(!condition)throw Error('Failed: '+name);
    checks.push(name);
  }
  async function deny(promise,name){
    try{await promise;}catch(e){
      if(e.code!=='permission-denied')throw Error(name+' returned '+e.code+' instead of permission-denied');
      checks.push(name);return;
    }
    throw Error('Rules unexpectedly allowed '+name);
  }
  const stamp=()=>firebase.firestore.FieldValue.serverTimestamp();
  const server={source:'server'};
  const text=stringValue=>({stringValue});
  const timestamp=timestampValue=>({timestampValue});
  async function seed(name,fields){
    const url=location.origin+'/v1/projects/'+project+'/databases/(default)/documents/'+name;
    const response=await fetch(url,{method:fields===null?'DELETE':'PATCH',redirect:'error',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},
      body:fields===null?undefined:JSON.stringify({fields})});
    if(!response.ok)throw Error('Emulator setup failed: '+await response.text());
  }
  function db(id,verified=true,provider='google.com',name=id||'guest'){
    const app=firebase.initializeApp({projectId:project},name);
    const store=app.firestore();
    store.useEmulator(host,port,id?{mockUserToken:{sub:id,email_verified:verified,firebase:{sign_in_provider:provider}}}:{});
    return store;
  }
  firebase.firestore.setLogLevel('silent');
  const editor=db('editor'),other=db('other'),student=db('student'),stranger=db('stranger'),guest=db(''),unverified=db('unverified',false);
  for(const id of ['editor','other','unverified'])await seed('admins/'+id,{active:{booleanValue:true}});
  const key='student~ob~115',report='reports/'+key,review='reportReviews/'+key;
  const profile='talkProfiles/student',nickname='테스트학생';
  const password=db('student',true,'password','password'),unchecked=db('student',false,'google.com','unchecked');
  const submit=(extras={},client=student)=>{
    const b=client.batch();
    const payload={uid:'student',sid:'ob',no:'115',status:'open',category:'해설',reporterName:nickname,
      moderatorNote:'',message:'.',lastSubmittedAt:stamp(),updatedAt:stamp(),...extras};
    if(payload.reporterName===undefined)delete payload.reporterName;
    b.set(client.doc(report),payload);
    b.set(client.doc('reportLimits/student'),{lastSubmittedAt:stamp()});
    return b.commit();
  };
  const action=(overrides={})=>({state:'requested',actor:'editor',action:'retry',
    instruction:'원문과 비교해 주세요.',updatedAt:stamp(),...overrides});
  async function checkIdentity(stage){
    await deny(submit(),stage+' without a profile');
    await seed(profile,{name:text('익명')});
    await deny(submit({reporterName:'익명'}),stage+' with an invalid matching profile name');
    await seed(profile,{name:text(nickname)});
    await deny(submit({reporterName:undefined}),stage+' missing the profile name');
    await deny(submit({reporterName:'다른학생'}),stage+' with a mismatched profile name');
    for(const user of [password,unchecked]){
      await user.enableNetwork();
      await deny(submit({},user),stage+' via '+user.app.name+' account');
      await user.disableNetwork();
    }
  }
  await checkIdentity('creation');
  await deny(submit({automation:{phase:'applied'}}),'reporter spoofed automation on create');
  await submit();
  const initial=(await student.doc(report).get(server)).data();
  ok(initial.message==='.'&&initial.reporterName===nickname,'one-character report with verified nickname accepted');
  await deny(submit(),'rapid repeated report');
  await deny(stranger.doc(report).get(server),'another account reading report');
  await deny(guest.doc(report).get(server),'anonymous reading report');
  // Release idle WebChannels. Chromium caps simultaneous connections per host.
  await Promise.all([stranger.disableNetwork(),guest.disableNetwork()]);
  await deny(student.doc(report).update({automation:{phase:'decision'}}),'reporter spoofed a decision');
  await deny(editor.doc(report).update({automation:{phase:'decision'},updatedAt:stamp()}),'client admin spoofed phase');
  await deny(editor.doc(report).update({reporterName:'다른학생',updatedAt:stamp()}),'client admin changed reporter name');
  await deny(editor.doc(review).set(action()),'client created a new decision');
  const t='2026-01-01T00:00:00.123456Z',previous='2025-12-31T23:59:59.123456Z';
  const task={sid:text('ob'),no:text('115'),state:text('pending'),lastSubmittedAt:timestamp(t),
    updatedAt:timestamp(t),reason:text('추가 확인 필요'),proposal:text(''),question:text('어떻게 진행할까요?')};
  const setReport=(phase='decision',status='reviewing',time=t,extra={})=>seed(report,{
    uid:text('student'),sid:text('ob'),no:text('115'),message:text('.'),category:text('해설'),status:text(status),
    lastSubmittedAt:timestamp(time),updatedAt:timestamp(t),moderatorNote:text(''),
    automation:{mapValue:{fields:{phase:text(phase)}}},...extra
  });
  await seed(review,task);
  await setReport();
  ok((await student.doc(report).get(server)).data().automation.phase==='decision','reporter sees decision phase');
  await editor.disableNetwork();
  const pending=store=>store.collection('reportReviews').where('state','==','pending').get(server);
  for(const user of [student,stranger,guest,unverified]){
    await user.enableNetwork();
    await deny(user.doc(review).get(server),'non-admin reading private decision');
    await deny(pending(user),'non-admin listing decisions');
    await deny(user.doc(review).update(action({actor:user.app.name})),'non-admin instructing agent');
    await user.disableNetwork();
  }
  await editor.enableNetwork();
  ok((await pending(editor)).size===1,'admin can listen to pending decisions');
  await deny(editor.doc(review).delete(),'admin deleting decision');
  for(const [bad,label] of [[{action:'publish'},'action'],[{actor:'other'},'identity'],[{instruction:''},'empty instruction'],
    [{instruction:'X'.repeat(1001)},'long instruction'],[{updatedAt:firebase.firestore.Timestamp.fromMillis(0)},'client timestamp'],
    [{proposal:'override'},'new proposal'],[{state:'done'},'state'],[{untrusted:true},'extra field']])
    await deny(editor.doc(review).update(action(bad)),'invalid '+label);
  await setReport('write');
  await deny(editor.doc(review).update(action()),'still drafting');
  await setReport('decision','reviewing',t,{moderatorNote:text('관리자가 확인했습니다.')});
  await deny(editor.doc(review).update(action()),'manual reply supersedes pending decision');
  await setReport('decision','resolved');
  await deny(editor.doc(review).update(action()),'already resolved');
  await setReport('decision','reviewing',previous);
  await deny(editor.doc(review).update(action()),'stale report timestamp');
  await setReport();
  await editor.runTransaction(async tx=>{
    const task=(await tx.get(editor.doc(review))).data(),row=(await tx.get(editor.doc(report))).data();
    ok(task.lastSubmittedAt.isEqual(row.lastSubmittedAt),'transaction sees matching timestamps');
    tx.update(editor.doc(review),action());
  });
  ok((await pending(editor)).empty,'retry accepted exactly once');
  await deny(editor.doc(review).update(action({action:'dismiss'})),'duplicate decision');
  await student.enableNetwork();
  ok((await student.doc(report).get(server)).data().moderatorNote==='','no private instruction leaked');
  await seed(review,task);
  await editor.doc(review).update(action({action:'dismiss',instruction:'기존 문항을 유지했습니다.'}));
  ok((await editor.doc(review).get(server)).data().action==='dismiss','dismiss accepted');
  await seed(review,task);
  await seed('reportLimits/student',{lastSubmittedAt:timestamp(previous)});
  await seed(profile,null);
  await checkIdentity('resubmission');
  await deny(submit({automation:{phase:'applied'}}),'reporter spoofed automation on resubmission');
  await submit({message:'다시 확인해 주세요.'});
  const next=(await student.doc(report).get(server)).data();
  ok(next.reporterName===nickname,'resubmission stored the verified nickname');
  ok(next.status==='open'&&!Object.hasOwn(next,'automation'),'resubmission removed all prior automation');
  await deny(editor.doc(review).update(action()),'prior instruction after resubmission');

  // A report-bound manual edit also needs the reporter's approval.
  const draftPath='reportDrafts/'+key;
  const draft={explanation:'사본의 오탈자를 바로잡습니다.',reason:'원문과 대조했습니다.',references:[],answerMode:'keep',answers:[]};
  const request=(fields={})=>({state:'requested',actor:'editor',sid:'ob',no:'115',lastSubmittedAt:next.lastSubmittedAt,
    expectedRevision:0,updatedAt:stamp(),draft,...fields});
  await deny(student.doc(draftPath).get(server),'reporter reading an unpublished draft request');
  await deny(student.doc(draftPath).set(request({actor:'student'})),'reporter creating admin draft');
  await deny(editor.doc(draftPath).set(request({actor:'other'})),'draft actor mismatch');
  await deny(editor.doc(draftPath).set(request({no:'116'})),'wrong draft question');
  await deny(editor.doc(draftPath).set(request({expectedRevision:-1})),'negative revision');
  await deny(editor.doc(draftPath).set(request({lastSubmittedAt:firebase.firestore.Timestamp.fromMillis(0)})),'draft for an older report');
  await deny(editor.doc(draftPath).set(request({state:'approved'})),'client approved own draft');
  await deny(editor.doc(draftPath).set(request({draft:{...draft,references:['javascript:bad']}})),'unsafe draft link');
  await deny(editor.doc(draftPath).set(request({draft:{...draft,secret:'private'}})),'unexpected draft fields');
  const ref=editor.doc(draftPath);
  await editor.runTransaction(async tx=>{
    const source=await tx.get(editor.doc(report));
    const current=await tx.get(editor.doc('corrections/ob~115'));
    const prior=await tx.get(ref);
    ok(!prior.exists&&!current.exists&&source.data().status==='open','can prepare first draft without a correction');
    tx.set(ref,request({lastSubmittedAt:source.data().lastSubmittedAt}));
  });
  ok((await ref.get(server)).data().state==='requested','draft was queued, not published');
  await deny(ref.set(request()),'duplicate pending draft');
  await deny(ref.delete(),'client deleted admin draft');
  await deny(editor.collection('reportDrafts').get(server),'client enumerated admin draft requests');
  await seed(draftPath,{state:text('sent')});
  await ref.set(request());
  ok((await ref.get(server)).data().state==='requested','can replace an already handled draft');
  await seed(draftPath,{state:text('sent')});

  const proposalId='85763f0c-4ad0-447e-a5dc-f1900b3a78d3';
  const proposal={mapValue:{fields:{id:text(proposalId),before:text('사본'),explanation:text('오탈자 수정'),reason:text('원문 대조'),
    references:{arrayValue:{values:[]}},beforeAnswers:{arrayValue:{values:[{integerValue:'1'}]}},
    answers:{arrayValue:{values:[{integerValue:'1'}]}}}}};
  const vote=(fields={})=>({vote:'O',voteId:proposalId,updatedAt:stamp(),votedAt:stamp(),...fields});
  const mine=student.doc(report);
  await deny(mine.update(vote()),'vote before the proposal');
  await setReport('decision','reviewing',t,{proposal});
  await deny(mine.update(vote()),'vote outside approval phase');
  await setReport('approval','resolved',t,{proposal});
  await deny(mine.update(vote()),'vote after resolution');
  await setReport('approval','reviewing',t,{proposal,moderatorNote:text('관리자가 답변했습니다.')});
  await deny(mine.update(vote()),'vote after manual response');
  await setReport('approval','reviewing',t,{proposal});
  const ready=(await mine.get(server)).data();
  ok(!Object.hasOwn(ready,'reporterName'),'legacy proposal has no nickname');
  await seed(profile,null);
  await deny(ref.set(request({lastSubmittedAt:ready.lastSubmittedAt})),'draft replacing a pending approval');
  await deny(editor.doc(report).update(vote()),'admin cannot vote instead of reporter');
  await deny(editor.doc(report).update({proposal:{id:proposalId},updatedAt:stamp()}),'admin cannot inject a proposal');
  await editor.disableNetwork();
  for(const user of [guest,stranger]){
    await user.enableNetwork();
    await deny(user.doc(report).update(vote()),'non-reporter vote');
    await user.disableNetwork();
  }
  for(const [bad,label] of [[{vote:'Y'},'unsupported vote'],[{voteId:'stale'},'prior proposal'],
    [{moderatorNote:'changed'},'moderator note tampering'],[{proposal:{id:proposalId}},'proposal tampering'],
    [{votedAt:firebase.firestore.Timestamp.fromMillis(0)},'forged vote time']])
    await deny(mine.update(vote(bad)),label);
  const withoutId=vote();delete withoutId.voteId;
  await deny(mine.update(withoutId),'missing proposal id');
  await student.runTransaction(async tx=>{
    const row=(await tx.get(mine)).data();
    tx.update(mine,vote({voteId:row.proposal.id}));
  });
  ok((await mine.get(server)).data().vote==='O','legacy proposal accepted without a profile');
  await deny(mine.update(vote({vote:'X'})),'cannot reverse a recorded vote');
  await deny(mine.update(vote()),'cannot vote twice');
  await seed(profile,{name:text(nickname)});
  await setReport('approval','reviewing',t,{proposal,reporterName:text(nickname)});
  await mine.update(vote({vote:'X'}));
  ok((await mine.get(server)).data().vote==='X','one review request allowed');
  await deny(mine.update(vote()),'cannot approve after requesting review');
  await seed('reportLimits/student',{lastSubmittedAt:timestamp(previous)});
  await submit();
  const renewed=(await mine.get(server)).data();
  ok(!['automation','vote','voteId','proposal','votedAt'].some(k=>Object.hasOwn(renewed,k)),'new submission strips proposal and vote');
  await student.disableNetwork();
  await editor.enableNetwork();

  const control='reviewControl/public';
  await seed(control,{key:text('fake-public-value')});
  ok((await editor.doc(control).get(server)).exists,'admin can read notification configuration');
  await deny(editor.collection('reviewControl').get(server),'list notification configuration');
  await deny(editor.doc(control).set({key:'different'}),'client modified notification configuration');
  await deny(editor.doc('reviewControl/private').get(server),'private config visible to client admin');
  const device='reviewDevices/'+'a'.repeat(64);
  const registration=(uid='editor',endpoint='https://fcm.googleapis.com/fcm/send/mock')=>({uid,endpoint,updatedAt:stamp()});
  for(const user of [student,guest,unverified]){
    await user.enableNetwork();
    await deny(user.doc(control).get(server),'non-admin reading public key');
    await deny(user.doc(device).set(registration(user.app.name)),'non-admin device registration');
    await user.disableNetwork();
  }
  await deny(editor.doc('reviewDevices/invalid').set(registration()),'invalid device id');
  await deny(editor.doc(device).set(registration('other')),'registering a device for a different admin');
  await deny(editor.doc(device).set(registration('editor','http://example.invalid')),'insecure web push endpoint');
  await deny(editor.doc(device).set({...registration(),secret:'extra'}),'extra device data');
  await editor.doc(device).set(registration());
  await editor.doc(device).set(registration('editor','https://fcm.googleapis.com/fcm/send/mock2'));
  ok((await editor.doc(device).get(server)).data().endpoint.endsWith('mock2'),'admin registers and updates own device');
  await deny(editor.collection('reviewDevices').get(server),'enumerating subscription endpoints');
  for(const user of [other,student,guest]){
    await user.enableNetwork();
    await deny(user.doc(device).get(server),'another user reading device endpoint');
    await deny(user.doc(device).set(registration(user.app.name)),'another user taking over device');
    await deny(user.doc(device).delete(),'another user unregistering device');
    await user.disableNetwork();
  }
  await editor.doc(device).delete();
  await editor.doc(device).set(registration());
  await seed('admins/editor',{active:{booleanValue:false}});
  await deny(editor.doc(device).get(server),'revoked admin reading device');
  await deny(editor.doc(control).get(server),'revoked admin reading public key');
  await deny(pending(editor),'revoked admin reading decisions');
  return checks.length;
}

async function run(){
  const jar=process.env.FIRESTORE_EMULATOR_JAR||path.join(os.homedir(),'.cache','firebase','emulators','cloud-firestore-emulator-v1.22.0.jar');
  assert.ok(fs.existsSync(jar),'Set FIRESTORE_EMULATOR_JAR to an installed Firestore emulator JAR');
  const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,'bin','java'):'java';
  const socket=net.createServer();
  socket.listen(0,host);await once(socket,'listening');
  const port=socket.address().port;
  socket.close();await once(socket,'close');
  const emulator=spawn(java,['-jar',jar,'--host',host,'--port',String(port),'--project_id',project,
    '--rules',path.join(root,'firestore.rules'),'--single_project_mode','--single_project_mode_error'],{windowsHide:true});
  let output='',browser,timer,launchError;
  emulator.on('error',e=>{launchError=e;});
  for(const stream of [emulator.stdout,emulator.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-6000);});
  try{
    const endpoint='http://'+host+':'+port;
    const deadline=Date.now()+30000;
    while(true){
      if(launchError)throw launchError;
      if(Date.now()>deadline||emulator.exitCode!==null)throw Error('Emulator did not start.\n'+output);
      try{const response=await fetch(endpoint,{signal:AbortSignal.timeout(1000),redirect:'error'});if(response.ok)break;}catch{}
      await delay(200);
    }
    browser=await chromium.launch({channel:'chrome'});
    const page=await browser.newPage({serviceWorkers:'block'});
    if(process.env.SCH_REVIEW_DEBUG){
      page.on('console',m=>console.log(m.type(),m.text().slice(0,240)));
      page.on('requestfailed',r=>console.log('request failed',r.failure(),r.url().split('?')[0]));
      page.on('response',r=>console.log(r.status(),r.url().split('?')[0]));
    }
    const external=[];
    await page.route(url=>url.origin!==endpoint,route=>{external.push(route.request().url());return route.abort();});
    await page.goto(endpoint);
    await page.addScriptTag({path:path.join(root,'vendor','firebase.js')});
    const count=await Promise.race([page.evaluate(verifyRules,{host,port,project}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out testing Firestore rules.\n'+output)),75000);})]);
    assert.deepEqual(external,[]);
    console.log('Firestore emulator passed',count,'review, notification and resubmission checks.');
  }finally{
    clearTimeout(timer);emulator.kill();
    if(browser)await browser.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
