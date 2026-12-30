const fs=require('node:fs'),path=require('node:path');
const {initializeTestEnvironment,assertSucceeds:rulesSucceeds,assertFails}=require('@firebase/rules-unit-testing');
async function assertSucceeds(operation,scenario='a permitted Firestore operation') {
  const failure=new Error('Rules rejected '+scenario);
  Error.captureStackTrace(failure,assertSucceeds);
  try {return await rulesSucceeds(operation);}
  catch (cause) {failure.cause=cause;throw failure;}
}
const {doc,setDoc,updateDoc,getDoc,getDocs,collection,query,where,deleteDoc,deleteField,writeBatch,runTransaction,serverTimestamp,Timestamp,setLogLevel}=require('firebase/firestore');
setLogLevel('silent');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8')}});
 try{
 const google={email_verified:true,firebase:{sign_in_provider:'google.com'}};
 const admin=env.authenticatedContext('editor',google).firestore(),a=env.authenticatedContext('reporter',google).firestore(),b=env.authenticatedContext('stranger',google).firestore(),unverified=env.authenticatedContext('unverified',{...google,email_verified:false}).firestore(),guest=env.unauthenticatedContext().firestore();
 const nonGoogle=env.authenticatedContext('reporter',{email_verified:true,firebase:{sign_in_provider:'password'}}).firestore();
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'admins/editor'),{active:true});});
 {
   const papers='examReviews/editor/papers',review=papers+'/'+'a'.repeat(32),question=review+'/items/0000',picture=review+'/crops/000001';
   const head={v:1,sid:'pm',source:'Private paper',year:null,count:51,done:0,pos:0,number:'1',status:'uploading',rev:1,updated:serverTimestamp()};
   const part={base:'{}',edit:'{}',rev:1},crop={webp:require('firebase/firestore').Bytes.fromUint8Array(new Uint8Array(32))};
   const otherAdmin=env.authenticatedContext('otherAdmin',google).firestore();
   const password=env.authenticatedContext('editor',{email_verified:true,firebase:{sign_in_provider:'password'}}).firestore();
   await env.withSecurityRulesDisabled(async c=>setDoc(doc(c.firestore(),'admins/otherAdmin'),{active:true}));
   for(const client of [guest,a,password,otherAdmin]){
     await assertFails(getDocs(collection(client,papers)));
     await assertFails(setDoc(doc(client,review),head));
   }
   await assertFails(setDoc(doc(a,review.replace('editor','reporter')),head));
   await assertFails(setDoc(doc(admin,review),{...head,pdf:'raw'}));
   await assertFails(setDoc(doc(admin,question),part));
   await assertSucceeds(setDoc(doc(admin,review),head));
   await assertSucceeds(setDoc(doc(admin,question),part));
   const cleanup=writeBatch(admin);
   for(let first=1;first<=50;first+=25){
     const upload=writeBatch(admin);
     for(let i=first;i<first+25;i++){
       const ref=doc(admin,review+'/items/'+String(i).padStart(4,'0'));
       upload.set(ref,part);
       cleanup.delete(ref);
     }
     await assertSucceeds(upload.commit(),'upload a full batch of review items');
   }
   await assertFails(setDoc(doc(admin,picture),{...crop,file:'pdf'}));
   await assertSucceeds(setDoc(doc(admin,picture),crop));
   for(const client of [guest,a,password,otherAdmin]){
     for(const key of [review,question,picture]){
       await assertFails(getDoc(doc(client,key)));
       await assertFails(deleteDoc(doc(client,key)));
     }
   }
   const phase=(status,rev)=>({status,rev,updated:serverTimestamp()});
   await assertSucceeds(updateDoc(doc(admin,review),phase('ready',2)));
   await assertFails(setDoc(doc(admin,picture),crop));
   await assertFails(updateDoc(doc(admin,review),phase('ready',2)));
   await assertFails(updateDoc(doc(admin,question),{edit:'changed',rev:3}));
   const patch=(rev,change={})=>{
     const batch=writeBatch(admin);
     batch.update(doc(admin,review),phase('ready',rev));
     batch.update(doc(admin,question),{edit:'changed',rev,...change});
     return batch.commit();
   };
   await assertFails(patch(3,{base:'tampered'}));
   await assertSucceeds(patch(3));
   await assertFails(deleteDoc(doc(admin,review)));
   const paper='a'.repeat(32),job=doc(admin,'examAdmissions/editor~'+paper);
   const queue=(rev,action='verifying')=>{
     const b=writeBatch(admin);
     b.update(doc(admin,review),phase(action,rev));
     b.set(job,{uid:'editor',paper,action,rev,state:'queued',submitted:serverTimestamp(),consent:action==='registering'});
     return b.commit();
   };
   await assertFails(queue(4));
   await assertFails(updateDoc(doc(admin,review),{...phase('ready',4),result:{ok:true,rev:4}}));
   await assertSucceeds(updateDoc(doc(admin,review),{...phase('ready',4),done:51}));
   await assertFails(queue(5,'registering'));
   await assertFails(updateDoc(doc(admin,review),phase('verifying',5)));
   await assertSucceeds(queue(5));
   await assertFails(deleteDoc(job));
   await assertFails(patch(6));
   await assertFails(updateDoc(doc(admin,review),phase('registered',6)));
   const cancel=writeBatch(admin);
   cancel.update(doc(admin,review),phase('ready',6));
   cancel.delete(job);
   await assertSucceeds(cancel.commit());
   await assertSucceeds(updateDoc(doc(admin,review),phase('frozen',7)));
   await assertFails(patch(8));
   await assertSucceeds(updateDoc(doc(admin,review),phase('deleting',8)));
   await assertSucceeds(cleanup.commit(),'delete a full batch of review items');
   for(const key of [picture,question,review])await assertSucceeds(deleteDoc(doc(admin,key)));
 }
 const bankDraft='bankDrafts/'+('b'.repeat(20));
 const bankProposal={key:'pm~extra-1',kind:'add',payload:'{"schemaVersion":1}',author:'editor',createdAt:serverTimestamp()};
 for(const client of [guest,a,unverified]){
   await assertFails(getDoc(doc(client,bankDraft)));
   await assertFails(getDocs(collection(client,'bankDrafts')));
   await assertFails(setDoc(doc(client,bankDraft),bankProposal));
 }
 await assertFails(setDoc(doc(admin,bankDraft),{...bankProposal,author:'stranger'}));
 await assertFails(setDoc(doc(admin,bankDraft),{...bankProposal,kind:'publish'}));
 await assertFails(setDoc(doc(admin,bankDraft),{...bankProposal,key:'bad id'}));
 await assertFails(setDoc(doc(admin,bankDraft),{...bankProposal,payload:'x'.repeat(180001)}));
 await assertSucceeds(setDoc(doc(admin,bankDraft),bankProposal),'administrator creates a private question proposal');
 await assertSucceeds(getDocs(collection(admin,'bankDrafts')));
 await assertFails(updateDoc(doc(admin,bankDraft),{payload:'overwritten'}));
 await assertFails(deleteDoc(doc(admin,bankDraft)));
 await assertFails(getDoc(doc(guest,bankDraft)));
 const key='an~test-review',p=`corrections/${key}`;
 const value={sid:'an',no:'test-review',basis:'a'.repeat(64),explanation:'Reviewed source',reason:'Source contradiction',references:['https://example.com/evidence'],answerMode:'replace',answers:[2],enabled:true,revision:1,updatedAt:serverTimestamp()};
 function publish(db,data=value,actor='editor',history=true,path=p){
   const batch=writeBatch(db);
   batch.set(doc(db,path),data);
   if(history)batch.set(doc(db,`${path}/history/${data.revision}`),{correction:data,editorUid:actor,updatedAt:serverTimestamp()});
   return batch.commit();
 }
 await assertFails(setDoc(doc(a,'admins/reporter'),{active:true}));await assertFails(setDoc(doc(admin,'admins/reporter'),{active:true}));
 await assertFails(getDoc(doc(a,'admins/editor')));await assertSucceeds(getDoc(doc(a,'admins/reporter')));
 await assertFails(publish(a,value,'reporter'));await assertFails(publish(guest));await assertFails(publish(admin,value,'editor',false));
 await assertFails(publish(admin,{...value,references:['javascript:alert(1)']}));await assertFails(publish(admin,{...value,explanation:'x'.repeat(40001)}));
 await assertFails(publish(admin,{...value,answers:[2,2]}));await assertFails(publish(admin,{...value,answers:[21]}));await assertFails(publish(admin,value,'another-editor'));
 await assertSucceeds(publish(admin));await assertSucceeds(getDoc(doc(guest,p)));await assertSucceeds(getDocs(collection(guest,'corrections')));
 await assertFails(getDoc(doc(a,`${p}/history/1`)));await assertSucceeds(getDoc(doc(admin,`${p}/history/1`)));
 await assertFails(publish(admin,{...value,revision:3}));await assertFails(publish(admin,{...value,revision:2},'editor',false));
 await assertSucceeds(publish(admin,{...value,enabled:false,revision:2}));
 await assertFails(setDoc(doc(admin,`${p}/history/1`),{editorUid:'editor'}));await assertFails(deleteDoc(doc(admin,p)));await assertFails(deleteDoc(doc(admin,`${p}/history/1`)));
 const report={uid:'reporter',reporterName:'테스트학생',sid:'an',no:'pdf-0340',category:'문제·선지',message:'Please review the source.',status:'open',moderatorNote:'',lastSubmittedAt:serverTimestamp(),updatedAt:serverTimestamp()},rp='reports/reporter~an~pdf-0340';
 function submit(db,data=report,limit=true,rpath=rp){const batch=writeBatch(db);batch.set(doc(db,rpath),data);if(limit)batch.set(doc(db,`reportLimits/${data.uid}`),{lastSubmittedAt:serverTimestamp()});return batch.commit();}
 async function checkIdentity(){
   const {reporterName,...missing}=report;
   await assertFails(submit(a));
   await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/reporter'),{name:reporterName});});
   await assertFails(submit(a,missing));
   await assertFails(submit(a,{...report,reporterName:'다른학생'}));
   await assertFails(submit(nonGoogle));
 }
 await checkIdentity();
 for(const n of [18,19]){
   const uid='csexam'+n,db=env.authenticatedContext(uid,google).firestore();
   await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/'+uid),{name:'원문확인'});});
   const send=i=>submit(db,{...report,uid,reporterName:'원문확인',sid:'cs',no:'cs-2025-3-'+i},true,'reports/'+uid+'~cs~cs-2025-3-'+i);
   await assertFails(send(n===18?17:20));
   await assertSucceeds(send(n),'thoracic surgery report '+n);
   await env.withSecurityRulesDisabled(async c=>{
     for(const p of ['reports/'+uid+'~cs~cs-2025-3-'+n,'reportLimits/'+uid,'talkProfiles/'+uid])await deleteDoc(doc(c.firestore(),p));
   });
 }
 for(const n of [1,10,16,19,25]){
   const uid='anexam'+n,db=env.authenticatedContext(uid,google).firestore();
   await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/'+uid),{name:'원문확인'});});
   const send=i=>submit(db,{...report,uid,reporterName:'원문확인',no:'an-2026-2-'+i},true,'reports/'+uid+'~an~an-2026-2-'+i);
   await assertFails(send(26));
   await assertSucceeds(send(n),'anesthesia report '+n);
   await env.withSecurityRulesDisabled(async c=>{
     for(const p of ['reports/'+uid+'~an~an-2026-2-'+n,'reportLimits/'+uid,'talkProfiles/'+uid])await deleteDoc(doc(c.firestore(),p));
   });
 }
 {
   const uid='photouser',client=env.authenticatedContext(uid,google).firestore();
   const control='reviewControl/reportPhotos',id=uid+'~an~pdf-0340',path='reportImages/'+id;
   const bytes=n=>require('firebase/firestore').Bytes.fromUint8Array(new Uint8Array(n));
   const image={uid,photo:bytes(100),at:serverTimestamp()};
   const submitPhoto=(data,hasPhoto=true)=>{
     const batch=writeBatch(client);
     batch.set(doc(client,'reports/'+id),{...report,uid,...hasPhoto?{hasPhoto:true}:{}});
     batch.set(doc(client,'reportLimits/'+uid),{lastSubmittedAt:serverTimestamp()});
     if(data)batch.set(doc(client,path),data);
     else if(!hasPhoto)batch.delete(doc(client,path));
     return batch.commit();
   };
   await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'talkProfiles/'+uid),{name:report.reporterName}));
   await assertFails(setDoc(doc(client,control),{enabled:true}));
   await assertFails(submitPhoto(image));
   await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),control),{enabled:true,at:serverTimestamp()}));
   await assertSucceeds(getDoc(doc(client,control)));
   await assertFails(submitPhoto(null));
   await assertFails(submitPhoto({...image,uid:'editor'}));
   await assertFails(submitPhoto({...image,at:Timestamp.fromMillis(0)}));
   await assertFails(submitPhoto({...image,photo:bytes(307201)}));
   await assertFails(submitPhoto({...image,photo:'link'}));
   await assertFails(submitPhoto(image,false));
   await assertSucceeds(submitPhoto(image),'private photo in the same submission');
   for(const db of [admin,client])await assertSucceeds(getDoc(doc(db,path)));
   for(const db of [guest,b,a])await assertFails(getDoc(doc(db,path)));
   await assertFails(getDocs(collection(client,'reportImages')));
   await assertFails(deleteDoc(doc(client,path)));
   await assertFails(setDoc(doc(client,path),image));
   const reset=()=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'reportLimits/'+uid),{lastSubmittedAt:Timestamp.fromMillis(0)}));
   await reset();await assertFails(submitPhoto(null));
   await assertSucceeds(submitPhoto(image));await reset();
   await assertSucceeds(submitPhoto(null,false));
   await assertFails(getDoc(doc(admin,path)));
   await env.withSecurityRulesDisabled(async c=>{
     for(const path of [control,'reports/'+id,'reportLimits/'+uid,'talkProfiles/'+uid])await deleteDoc(doc(c.firestore(),path));
   });
 }
 const splitReporter=env.authenticatedContext('splitreporter',google).firestore();
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/splitreporter'),{name:'문항체크'});});
 const reportSplit=no=>submit(splitReporter,{...report,uid:'splitreporter',reporterName:'문항체크',sid:'pm',no},
   true,'reports/splitreporter~pm~'+no);
 await assertFails(reportSplit('424-2'));
 await assertFails(reportSplit('993'));
 await assertSucceeds(reportSplit('424-1'),'registered PM OX only');
 for(const [sid,no,wrong] of [['derm','13-2','13-3'],['eye','pdf-0440-2','pdf-0440-3'],
     ['path','29-5','29-6'],['pm','136-4','136-5'],['su','535-7','535-8'],['uro','360-9','360-10']]){
   const uid='split'+sid,db=env.authenticatedContext(uid,google).firestore();
   await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/'+uid),{name:'원문확인'});});
   const file=n=>submit(db,{...report,uid,reporterName:'원문확인',sid,no:n},true,'reports/'+uid+'~'+sid+'~'+n);
   await assertFails(file(wrong));
   await assertSucceeds(file(no),'restored source '+sid+' '+no);
 }
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/unverified'),{name:report.reporterName});});
 const patch={stem:'바르게 복원된 발문은?',choices:['수정한 첫 보기','두 번째 보기','복구한 보기'],answers:[3],
   answerMode:'replace',reason:'선지 누락',explanation:'세 번째 보기를 복원했습니다.',references:[]};
 const community={...value,...patch,no:'pdf-0341',editorName:report.reporterName};
 const publicPath='corrections/an~pdf-0341';
 const direct=(db,fields={},actor='reporter',history=true)=>publish(db,{...community,...fields},actor,history,publicPath);
 await assertFails(direct(guest));
 await assertFails(direct(unverified,{},'unverified'));
 await assertFails(direct(nonGoogle));
 await assertFails(direct(b,{},'stranger'));
 await assertFails(direct(a,{},'another'));
 await assertFails(direct(a,{},'reporter',false));
 await assertFails(publish(a,{...value,editorName:report.reporterName,revision:3},'reporter'));
 for(const fields of [
   {editorName:'다른학생'},{editorName:'관리자'},{reporterName:report.reporterName},{editorUid:'reporter'},
   {enabled:false},{basis:'nonsense'},{revision:2},{no:'pdf-0342'},{stem:' '},{stem:'1'.repeat(8001)},
   {choices:['가','나']},{choices:['가','','다']},{choices:['가','나',1]},
   {choices:['가','나','다'.repeat(2001)]},{choices:Array(21).fill('가')},
   {answers:[1,1]},{answers:[3,1]},{answers:[0]},{answers:[4]},{answers:[]},
   {answerMode:'keep',answers:[]},{answerMode:'ungraded'},{stemMissing:true},
   {stem:'원문에 발문이 복원되지 않았습니다.'},{references:['javascript:alert(1)']},{references:['https://name@example.com']},
   {explanation:' '},{reason:' '},{updatedAt:Timestamp.fromMillis(0)}
 ])await assertFails(direct(a,fields));
 await assertSucceeds(direct(a),'first direct edit with restored stem and three choices');
 await assertSucceeds(getDoc(doc(guest,publicPath)));
 await assertFails(getDoc(doc(a,publicPath+'/history/1')));
 await assertFails(getDoc(doc(b,publicPath+'/history/1')));
 await assertFails(deleteDoc(doc(a,publicPath)));
 await assertFails(deleteDoc(doc(a,publicPath+'/history/1')));
 await assertFails(setDoc(doc(a,publicPath+'/history/2'),{editorUid:'reporter',updatedAt:serverTimestamp(),correction:{...community,revision:2}}));
 await assertFails(direct(a,{revision:2,reason:'기여자만 변경'}));
 await assertFails(direct(a,{revision:2,stem:'새 발문?',basis:'c'.repeat(64)}));
 await assertFails(direct(a,{revision:2,stem:'새 발문?',enabled:false}));
 await assertFails(direct(a,{revision:3,stem:'새 발문?'}));
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'talkProfiles/stranger'),{name:'다른학생'}));
 await assertSucceeds(direct(b,{revision:2,editorName:'다른학생',stem:'원문에 발문이 복원되지 않았습니다.',
   stemMissing:true,answerMode:'ungraded',answers:[]},'stranger'),'second editor marking a missing stem');
 await assertFails(direct(a,{revision:2,stem:'덮어쓰기?'}));
 const crop=[1,0,0,10000,10000],corner=[1000,9950,9950,10000,10000];
 const large={choices:Array.from({length:20},(_,i)=>String(i+1)),answers:[1,10,20],
   references:Array.from({length:5},(_,i)=>'https://example.org/'+i)};
 for(const figure of [null,'1',{},[1],[1,0,0,60],[1,0,0,60,60,60],
   [0,0,0,50,50],[1001,0,0,50,50],[1.5,0,0,50,50],['1',0,0,50,50],
   [1,-1,0,50,50],[1,0,-1,50,50],[1,0,0,10001,50],[1,0,0,50,10001],
   [1,0.5,0,60,60],[1,0,0.5,60,60],[1,0,0,60.5,60],[1,0,0,60,60.5],
   [1,1,0,50,50],[1,0,1,50,50],[1,100,0,50,50],[1,0,100,50,50]])
   await assertFails(direct(a,{revision:3,...large,figure}));
 await assertSucceeds(direct(a,{revision:3,...large,figure:crop}),'20 choices, five references and a full-page crop');
 await assertFails(direct(a,{revision:4,...large,figure:crop}));
 await assertFails(direct(a,{revision:4,...large,figure:corner},'reporter',false));
 await assertSucceeds(direct(a,{revision:4,...large,figure:corner}),'change only the figure to a minimum-size crop');
 await assertFails(direct(a,{revision:5,...large,figure:[],editorName:'다른학생'}));
 await assertSucceeds(direct(a,{revision:5,...large,figure:[]}),'restore original figure');
 await assertFails(direct(a,{revision:6,...large}));
 for(const answerFigure of [null,'https://example.org',{},['hidden',1],[0,10,10,100,100],[1,0,0,45,100],[2,1,0,10001,300]])
   await assertFails(direct(a,{revision:6,...large,answerFigure}));
 await assertSucceeds(direct(a,{revision:6,...large,answerFigure:crop}),'answer-only crop');
 await assertSucceeds(direct(a,{revision:7,...large,answerFigure:['hidden']}),'hide only the explanation picture');
 await assertSucceeds(direct(a,{revision:8,...large,answerFigure:[]}),'restore only the explanation picture');
 await assertSucceeds(getDoc(doc(admin,publicPath+'/history/2')));
 await assertFails(submit(a,{...report,no:'test-review'},true,'reports/reporter~an~test-review'));
 await assertFails(submit(guest));await assertFails(submit(b));await assertFails(submit(a,report,false));await assertFails(submit(unverified,{...report,uid:'unverified'},true,'reports/unverified~an~pdf-0340'));
 await assertFails(submit(a,{...report,status:'resolved'}));await assertFails(submit(a,{...report,message:'x'.repeat(4001)}));await assertFails(submit(a,{...report,category:'forged'}));
 await assertSucceeds(submit(a));await assertFails(submit(a,{...report,message:'Immediate repeated submission'}));
 await assertSucceeds(getDoc(doc(a,rp)));await assertSucceeds(getDoc(doc(admin,rp)));await assertFails(getDoc(doc(b,rp)));await assertFails(getDoc(doc(guest,rp)));
 await assertSucceeds(getDocs(query(collection(a,'reports'),where('uid','==','reporter'))));await assertFails(getDocs(collection(a,'reports')));await assertSucceeds(getDocs(collection(admin,'reports')));
 await assertFails(updateDoc(doc(admin,rp),{status:'resolved',moderatorNote:'Corrected.',updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(admin,rp),{status:'reviewing',moderatorNote:'Please clarify.',automation:{phase:'clarify'},updatedAt:serverTimestamp()}));
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'reportLimits/reporter'),{lastSubmittedAt:Timestamp.fromMillis(0)}));
 const followUp={...report,previousNote:'Please clarify.',followUp:'세 번째 보기가 빠졌습니다.',suggestion:patch};
 await assertFails(submit(a,{...followUp,previousNote:'바꾼 답변'}));
 await assertFails(submit(a,{...followUp,message:'바꾼 원제보'}));
 await assertFails(submit(a,{...followUp,suggestion:{...patch,answers:[4]}}));
 await assertFails(submit(a,{...followUp,automation:{phase:'applied'}}));
 await assertFails(submit(a,{...followUp,suggestion:{...patch,figure:[1,0,0,40,70]}}));
 await assertSucceeds(submit(a,{...followUp,suggestion:{...patch,figure:crop}}));
 const id=rp.slice('reports/'.length),pub='corrections/an~pdf-0340';
 const draftRef=doc(admin,'reportDrafts/'+id);
 const draft={state:'requested',sid:report.sid,no:report.no,actor:'editor',updatedAt:serverTimestamp(),
   lastSubmittedAt:(await getDoc(doc(admin,rp))).data().lastSubmittedAt,expectedRevision:0,
   draft:{...patch,stem:'원문에 발문이 복원되지 않았습니다.',stemMissing:true,answerMode:'ungraded',answers:[]}};
 await assertFails(setDoc(draftRef,{...draft,draft:{...draft.draft,answerMode:'replace',answers:[2]}}));
 await assertFails(setDoc(draftRef,{...draft,draft:{...draft.draft,figure:[1,0,0,60,20]}}));
 await assertSucceeds(setDoc(draftRef,{...draft,draft:{...draft.draft,figure:crop}}));
 await env.withSecurityRulesDisabled(c=>deleteDoc(doc(c.firestore(),'reportDrafts/'+id)));
 const proposal={id:'e9985d25-c44b-49ae-94d1-f42278eb83a9',basis:value.basis,revision:0,manual:true,patch,
   beforeStem:'기존 발문?',beforeChoices:['가','나'],beforeStemMissing:false,beforeAnswers:[1],
   beforeAnswerMode:'keep',before:'해설',stemMissing:false,...patch};
 const offer=(fields={})=>({status:'reviewing',moderatorNote:'',proposal,automation:{phase:'approval'},
   updatedAt:serverTimestamp(),approvalRequested:false,previousNote:'Please clarify.',...fields});
 const accept={automation:{phase:'requested'},approvalRequested:true,suggestion:patch,updatedAt:serverTimestamp()};
 const hold={automation:{phase:'changes'},approvalRequested:false,updatedAt:serverTimestamp()};
 await assertFails(updateDoc(doc(a,rp),offer()));
 for(const bad of [{figure:crop},{beforeFigure:corner,figure:crop},{beforeFigure:[],figure:corner},
   {beforeFigure:[],figure:[1,0,0,49,50],patch:{...patch,figure:[1,0,0,49,50]}},{}])
   await assertFails(updateDoc(doc(admin,rp),offer({proposal:{...proposal,patch:{...patch,figure:crop},...bad}})));
 await assertFails(updateDoc(doc(admin,rp),offer({proposal:{...proposal,revision:1}})));
 await assertFails(updateDoc(doc(admin,rp),offer({proposal:{...proposal,choices:['다른 보기']}})));
 await assertFails(updateDoc(doc(admin,rp),offer({proposal:{...proposal,beforeStem:proposal.stem,
   beforeChoices:proposal.choices,beforeAnswers:proposal.answers,beforeAnswerMode:proposal.answerMode}})));
 await assertSucceeds(updateDoc(doc(admin,rp),offer()));
 await assertFails(updateDoc(doc(admin,rp),accept));
 await assertFails(updateDoc(doc(b,rp),accept));
 await assertFails(updateDoc(doc(a,rp),{...accept,suggestion:{...patch,stem:'다른 발문?'}}));
 await assertFails(updateDoc(doc(a,rp),{vote:'O',voteId:proposal.id,votedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(a,rp),hold));
 await assertFails(updateDoc(doc(a,rp),accept));
 proposal.id='2e98b37e-1891-41a0-9212-197987667529';
 await assertSucceeds(updateDoc(doc(admin,rp),offer()));
 await assertSucceeds(updateDoc(doc(a,rp),accept));
 await assertFails(updateDoc(doc(a,rp),hold));
 await assertFails(setDoc(draftRef,draft));
 const applied={status:'resolved',automation:{phase:'applied'},moderatorNote:'수정 완료',updatedAt:serverTimestamp(),
   approvalRequested:false,appliedProposal:proposal,appliedRevision:1,proposal:deleteField(),suggestion:deleteField()};
 const publishApproved=(fields={},meta={reportId:id})=>{
   const data={...value,...patch,no:report.no,reporterName:report.reporterName,...fields};
   const batch=writeBatch(admin);
   batch.set(doc(admin,pub),data);
   batch.set(doc(admin,pub+'/history/1'),{editorUid:'editor',updatedAt:serverTimestamp(),correction:data,...meta});
   batch.update(doc(admin,rp),applied);
   return batch.commit();
 };
 await assertFails(updateDoc(doc(admin,rp),applied));
 await assertFails(publishApproved({stem:'승인한 발문과 다름'}));
 await assertFails(publishApproved({reporterName:'다른학생'}));
 await assertFails(publishApproved({},{reportId:'stranger~an~pdf-0340'}));
 await assertFails(publishApproved({},{}));
 await assertSucceeds(publishApproved(),'publishing the approved patch, attribution and report in one batch');
 await assertSucceeds(updateDoc(doc(admin,rp),{moderatorNote:'추가 안내',updatedAt:serverTimestamp()}));
 const forged=writeBatch(admin);forged.update(doc(admin,rp),{message:'Change the reporter words',updatedAt:serverTimestamp()});await assertFails(forged.commit());
 // A reporter can accept a manual proposal in one write without ever receiving
 // administrator privileges or publishing a private account identifier.
 const note='확인하신 수정안을 문항에 반영했습니다.';
 async function pending(no,uid='reporter',draft=patch,preview={}){
   const id=uid+'~an~'+no,ref='reports/'+id,path='corrections/an~'+no;
   const initial={...report,no,uid};
   if(uid==='legacy')delete initial.reporterName;
   await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),ref),initial));
   const p={...proposal,...draft,patch:draft,...preview};
   await assertSucceeds(updateDoc(doc(admin,ref),offer({proposal:p,previousNote:''})),'admin proposing an immediate correction');
   const final={...applied,appliedProposal:p,moderatorNote:note};
   const correction={...value,...draft,no};
   if(initial.reporterName)correction.reporterName=initial.reporterName;
   function post(db,{change={},receipt={},meta={},skip='',actor=uid,omit=[]}={}){
     const data={...correction,...change};
     for(const field of omit)delete data[field];
     return runTransaction(db,async tx=>{
       if(skip!=='correction')tx.set(doc(db,path),data);
       if(skip!=='history')tx.set(doc(db,path+'/history/'+data.revision),{
         editorUid:actor,updatedAt:serverTimestamp(),correction:data,reportId:id,...meta});
       if(skip!=='report')tx.update(doc(db,ref),{...final,...receipt});
     });
   }
   return {ref,path,post,p};
 }
 const cropOnly={...patch,stem:proposal.beforeStem,choices:proposal.beforeChoices,answers:proposal.beforeAnswers,
   explanation:proposal.before,figure:crop};
 const {figure:ignored,...noQuestionImage}=cropOnly;
 const answerOffer=await pending('pdf-0317','reporter',{...noQuestionImage,answerFigure:crop},{beforeAnswerFigure:[]});
 await assertFails(answerOffer.post(a,{change:{answerFigure:corner}}));
 await assertFails(answerOffer.post(a,{omit:['answerFigure']}));
 await assertFails(answerOffer.post(a,{receipt:{appliedProposal:{...answerOffer.p,answerFigure:corner}}}));
 await assertSucceeds(answerOffer.post(a),'approval for the exact displayed explanation picture');
 const both=await pending('pdf-0318','reporter',{...cropOnly,answerFigure:corner},{beforeFigure:[],beforeAnswerFigure:[]});
 await assertFails(both.post(a,{change:{figure:corner,answerFigure:crop}}));
 await assertSucceeds(both.post(a),'review both crops without a text change');
 const figureOffer=await pending('pdf-0312','reporter',cropOnly,{beforeFigure:[]});
 await assertFails(figureOffer.post(a,{change:{figure:corner}}));
 await assertFails(figureOffer.post(a,{omit:['figure']}));
 await assertFails(figureOffer.post(a,{receipt:{appliedProposal:{...figureOffer.p,figure:corner}}}));
 await assertSucceeds(figureOffer.post(a),'reporter accepts a figure-only correction');
 const figureAudit=(await getDoc(doc(admin,figureOffer.path+'/history/1'))).data();
 if(figureAudit.editorUid!=='reporter'||JSON.stringify(figureAudit.correction.figure)!==JSON.stringify(crop))
   throw Error('Missing figure audit');
 const ready=await pending('pdf-0342');
 await assertFails(ready.post(b,{actor:'stranger'}));
 await assertFails(ready.post(admin,{actor:'editor'}));
 await assertFails(ready.post(nonGoogle));
 for(const skip of ['correction','history','report'])await assertFails(ready.post(a,{skip}));
 for(const change of [{stem:'다른 발문?'},{answers:[2]},{basis:'b'.repeat(64)},{enabled:false},
   {editorName:report.reporterName},{reporterName:'다른학생'},{uid:report.uid},{revision:2}])
   await assertFails(ready.post(a,{change}));
 await assertFails(ready.post(a,{meta:{reportId:id}}));
 await assertFails(ready.post(a,{actor:'editor'}));
 for(const receipt of [{moderatorNote:'임의 답변'},{message:'변조'},{appliedRevision:2},
   {appliedProposal:{...ready.p,id:'stale'}},{automation:{phase:'requested'}}])
   await assertFails(ready.post(a,{receipt}));
 await assertSucceeds(ready.post(a),'reporter accepts an exact proposal without a prior suggestion');
 await assertFails(ready.post(a));
 await assertFails(getDoc(doc(a,ready.path+'/history/1')));
 const audit=(await getDoc(doc(admin,ready.path+'/history/1'))).data();
 if(audit.editorUid!=='reporter'||audit.reportId!==ready.ref.slice('reports/'.length))throw Error('wrong reporter audit');
 const legacy=env.authenticatedContext('legacy',google).firestore();
 const historical=await pending('pdf-0343','legacy');
 await assertFails(historical.post(legacy,{change:{reporterName:report.reporterName}}));
 await assertSucceeds(historical.post(legacy),'a legacy reporter approves without attributing a new nickname');
 const anon=(await getDoc(doc(guest,historical.path))).data();
 if('editorName' in anon||'reporterName' in anon||'uid' in anon)throw Error('legacy identity disclosed');
 const stale=await pending('pdf-0344');
 await assertSucceeds(publish(a,{...community,no:'pdf-0344',stem:'다른 변경?'},'reporter',true,stale.path));
 await assertFails(stale.post(a,{change:{revision:2},receipt:{appliedRevision:2}}));
 const refused=await pending('pdf-0345');
 await assertSucceeds(updateDoc(doc(a,refused.ref),hold));
 await assertFails(refused.post(a));
 const automatic=await pending('pdf-0346');
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),automatic.ref),{'proposal.manual':false}));
 await assertFails(automatic.post(a));
 // An administrator may replace a pending draft independently of the vote.
 // Test the same three-document commit against each prior report state.
 const reviewedText='관리자가 검수한 수정안을 문항에 반영했습니다.';
 const finalPatch={...patch,stem:'관리자가 검수한 발문은?',answers:[1,20],
   choices:Array.from({length:20},(_,i)=>'보기 '+(i+1)),explanation:'두 보기를 모두 인정합니다.',
   references:Array.from({length:5},(_,i)=>'https://example.org/reference/'+i)};
 async function adminFixture(no,prior={},revision=0,previousFigure) {
   const old={...report,no,...prior},path='corrections/an~'+no;
   if(old.uid==='legacy')delete old.reporterName;
   const id=old.uid+'~an~'+no,ref='reports/'+id;
   const original={...value,no,...patch,revision,editorName:'다른학생',...(previousFigure?{figure:previousFigure}:{})};
   await env.withSecurityRulesDisabled(async context=>{
     const db=context.firestore();
     await setDoc(doc(db,ref),old);
     if(revision)await setDoc(doc(db,path),original);
   });
   const before=revision ? {before:original.explanation,beforeChoices:original.choices,beforeStem:original.stem,
     beforeAnswers:original.answers,beforeAnswerMode:original.answerMode} : {};
   const reviewed={...proposal,...before,...finalPatch,id:require('node:crypto').randomUUID(),revision,patch:finalPatch};
   function commit(db=admin,{actor='editor',skip='',edit={},meta={},receipt={},preview={},draft=finalPatch}={}){
     const {figure,...displayFields}=draft;
     const p={...reviewed,...displayFields,patch:draft,...preview};
     const data={...value,...draft,no,basis:p.basis,revision:revision+1,
       ...(old.reporterName?{reporterName:old.reporterName}:{}),...edit};
     const result={...applied,moderatorNote:reviewedText,adminReviewed:true,appliedRevision:revision+1,appliedProposal:p,
       vote:deleteField(),voteId:deleteField(),votedAt:deleteField(),...receipt};
     return runTransaction(db,async tx=>{
       if(skip!=='correction')tx.set(doc(db,path),data);
       if(skip!=='history')tx.set(doc(db,path+'/history/'+data.revision),{
         correction:data,editorUid:actor,updatedAt:serverTimestamp(),reportId:id,...meta});
       if(skip!=='report')tx.update(doc(db,ref),result);
     });
   }
   async function verify(){
     const r=(await getDoc(doc(aFor(old.uid),ref))).data();
     const c=(await getDoc(doc(guest,path))).data();
     const h=(await getDoc(doc(admin,path+'/history/'+(revision+1)))).data();
     if(r.status!=='resolved'||!r.adminReviewed||r.appliedRevision!==revision+1||r.appliedProposal.id!==reviewed.id||
        ['proposal','suggestion','vote','voteId','votedAt'].some(field=>field in r)||
        c.reporterName!==old.reporterName||'editorUid' in c||'reportId' in c||c.stem!==finalPatch.stem||
        h.editorUid!=='editor'||h.reportId!==id||h.correction.stem!==c.stem)
       throw Error('Inconsistent report, correction and audit history after admin publication');
   }
   return {commit,verify};
 }
 const aFor=uid=>uid==='legacy'?legacy:a;
 const restore=await adminFixture('pdf-0313',{category:'그림·표'},1,corner);
 await assertFails(restore.commit(admin,{draft:patch}));
 await assertFails(restore.commit(admin,{draft:patch,preview:{beforeFigure:crop,figure:[]}}));
 await assertSucceeds(restore.commit(admin,{draft:patch,preview:{beforeFigure:corner,figure:[]}}),
   'administrator restores the original figure and omits the crop from the public correction');
 const preserve=await adminFixture('pdf-0314',{},1,crop);
 await assertFails(preserve.commit(admin,{draft:{...finalPatch,figure:crop},preview:{figure:crop}}));
 await assertSucceeds(preserve.commit(admin,{draft:{...finalPatch,figure:crop}}),
   'unchanged crop remains in a full patch without extra preview fields');
 const openJob=await adminFixture('pdf-0330');
 for(const [db,actor] of [[a,'reporter'],[b,'stranger'],[unverified,'unverified'],[guest,'editor']])
   await assertFails(openJob.commit(db,{actor}));
 for(const skip of ['history','correction','report'])await assertFails(openJob.commit(admin,{skip}));
 for(const edit of [{reporterName:'다른학생'},{editorName:'관리자'},{enabled:false},{basis:'d'.repeat(64)},
   {answers:[1]},{choices:['가']},{reason:'제보와 다른 사유'},{uid:'reporter'}])
   await assertFails(openJob.commit(admin,{edit}));
 for(const receipt of [{adminReviewed:false},{moderatorNote:'지정되지 않은 답변'},{message:'제보 변조'},
   {approvalRequested:true},{vote:'O'},{proposal},{suggestion:patch},{appliedRevision:2}])
   await assertFails(openJob.commit(admin,{receipt}));
 for(const preview of [{revision:1},{manual:false},{id:'bad'},{explanation:'본문과 다른 해설'},
   {beforeStem:finalPatch.stem,beforeChoices:finalPatch.choices,beforeAnswers:finalPatch.answers}])
   await assertFails(openJob.commit(admin,{preview}));
 for(const bad of [{choices:['보기']},{answers:[21]},{references:['javascript:alert(1)']},{uid:'sensitive'}])
   await assertFails(openJob.commit(admin,{draft:{...finalPatch,...bad}}));
 await assertFails(openJob.commit(admin,{meta:{editorUid:'reporter'}}));
 await assertFails(openJob.commit(admin,{meta:{reportId:'reporter~an~pdf-0331'}}));
 await assertSucceeds(openJob.commit(),'administrator resolves a new report in one commit with 20 choices and five references');
 await openJob.verify();
 await assertFails(openJob.commit());
 const awaiting={status:'reviewing',proposal,approvalRequested:false,automation:{phase:'approval'}};
 const priorAI={...awaiting,proposal:{...proposal,manual:false}};
 for(const [no,prior] of [
   ['pdf-0331',awaiting],['pdf-0332',{...awaiting,...accept}],['pdf-0333',priorAI],
   ['pdf-0334',{...priorAI,vote:'X',voteId:proposal.id,votedAt:serverTimestamp()}],
   ['pdf-0335',{...awaiting,...hold,uid:'legacy'}],
   ['pdf-0336',{status:'reviewing',automation:{phase:'clarify'},moderatorNote:'보충 요청'}]
 ]){
   const task=await adminFixture(no,prior);
   await assertSucceeds(task.commit(),'administrator supersedes '+no+' '+prior.automation.phase);
   await task.verify();
 }
 const changed=await adminFixture('pdf-0337',awaiting,1);
 await assertFails(changed.commit(admin,{preview:{basis:'c'.repeat(64)}}));
 await assertFails(changed.commit(admin,{preview:{revision:0}}));
 await assertSucceeds(changed.commit(),'administrator revises the current version even after an outdated proposal');
 await changed.verify();
 for(const [no,status] of [['pdf-0338','resolved'],['pdf-0339','dismissed']]){
   const closed=await adminFixture(no,{status,moderatorNote:'처리 완료'});
   await assertFails(closed.commit());
 }
 // A final edit belongs to this proposal, distinct from accepting an unchanged
 // patch or from publishing an unrelated community edit.
 const handoff={automation:{phase:'admin'},updatedAt:serverTimestamp()};
 const editedText='직접 다듬은 수정안을 문항에 반영했습니다.';
 async function editable(no,{worker=false,uid='reporter',revision=0}={}){
   const task=await pending(no,uid);
   const id=task.ref.slice('reports/'.length),jobPath='reviewJobs/'+id;
   const {manual,basis,revision:oldRevision,...comparison}=task.p;
   if(worker)await env.withSecurityRulesDisabled(async context=>{
     const db=context.firestore(),r=doc(db,task.ref);
     const submission=(await getDoc(r)).data().lastSubmittedAt;
     if(revision)await setDoc(doc(db,task.path),{...value,no,revision,editorName:'다른학생',
       explanation:comparison.before,stem:comparison.beforeStem,choices:comparison.beforeChoices,answers:comparison.beforeAnswers});
     await updateDoc(r,{proposal:comparison,approvalRequested:deleteField(),
       automation:{phase:'approval',reviewAt:submission,writeAt:submission}});
     await setDoc(doc(db,jobPath),{proposalId:comparison.id,phase:'approval',submission,basis,patch,revision,actor:'sch-codex'});
   });
   const edit=(db,{draft=finalPatch,preview={},change={},receipt={},...options}={})=>{
     const p={...task.p,revision,...draft,patch:draft,...preview};
     return task.post(db,{...options,change:{revision:revision+1,...draft,basis:p.basis,...change},
       receipt:{moderatorNote:editedText,appliedRevision:revision+1,appliedProposal:p,
         reporterEdited:true,approvalRequested:false,...receipt}});
   };
   async function verify(expectedId=comparison.id,draft=finalPatch){
     const r=(await getDoc(doc(aFor(uid),task.ref))).data();
     const c=(await getDoc(doc(guest,task.path))).data();
     const h=(await getDoc(doc(admin,task.path+'/history/'+(revision+1)))).data();
     if(!r.reporterEdited||r.adminReviewed||r.status!=='resolved'||r.automation.phase!=='applied'||
       r.appliedProposal.id!==expectedId||r.appliedProposal.patch.stem!==draft.stem||
       r.appliedRevision!==revision+1||['proposal','suggestion','vote','voteId','votedAt'].some(k=>k in r)||
       c.stem!==draft.stem||c.reporterName!==r.reporterName||'editorName' in c||'editorUid' in c||
       h.reportId!==id||h.editorUid!==uid||h.correction.stem!==c.stem)throw Error('Reporter edit not committed as shown');
   }
   return {...task,edit,jobPath,verify};
 }
 const figureEdit=await editable('pdf-0315',{worker:true});
 await assertFails(figureEdit.edit(a,{draft:cropOnly}));
 await assertFails(figureEdit.edit(a,{draft:cropOnly,preview:{beforeFigure:corner}}));
 await assertFails(figureEdit.edit(a,{draft:cropOnly,preview:{beforeFigure:[]},change:{figure:corner}}));
 await assertSucceeds(figureEdit.edit(a,{draft:cropOnly,preview:{beforeFigure:[]}}),
   'reporter replaces an automatic suggestion with a figure-only edit');
 await figureEdit.verify(figureEdit.p.id,cropOnly);
 const manualEdit=await editable('pdf-0320');
 for(const [db,actor] of [[b,'stranger'],[admin,'editor'],[nonGoogle,'reporter'],[guest,'reporter']])
   await assertFails(manualEdit.edit(db,{actor}));
 for(const skip of ['history','report','correction'])await assertFails(manualEdit.edit(a,{skip}));
 for(const change of [{reporterName:'다른학생'},{editorName:report.reporterName},{answers:[1]},
     {enabled:false},{explanation:'다른 해설'},{uid:'reporter'}])await assertFails(manualEdit.edit(a,{change}));
 for(const preview of [{id:require('node:crypto').randomUUID()},{basis:'d'.repeat(64)},{revision:1},
     {before:'변조'},{beforeStem:'변조?'},{manual:false},{explanation:'다른 해설'}])
   await assertFails(manualEdit.edit(a,{preview}));
 for(const receipt of [{reporterEdited:false},{moderatorNote:note},{message:'변조'},{adminReviewed:true},
     {proposal},{suggestion:patch},{vote:'O'},{approvalRequested:true}])
   await assertFails(manualEdit.edit(a,{receipt}));
 await assertFails(manualEdit.edit(a,{meta:{reportId:id}}));
 await assertFails(manualEdit.edit(a,{actor:'editor'}));
 for(const invalid of [{answers:[21]},{references:['javascript:alert(1)']},{uid:'reporter'}])
   await assertFails(manualEdit.edit(a,{draft:{...finalPatch,...invalid}}));
 const explanationOnly={answerMode:'keep',answers:[],reason:'사유',explanation:'해설만 변경',references:[]};
 await assertFails(manualEdit.edit(a,{draft:explanationOnly,omit:['stem','choices'],
   preview:{stem:'저장하지 않은 발문?',choices:proposal.beforeChoices,answers:proposal.beforeAnswers}}));
 await assertSucceeds(manualEdit.edit(a),'reporter edits the active administrator proposal and resolves the report');
 await manualEdit.verify();
 await assertFails(manualEdit.edit(a));
 await assertFails(updateDoc(doc(a,manualEdit.ref),handoff));
 const workerEdit=await editable('pdf-0321',{worker:true,revision:1});
 await assertFails(getDoc(doc(a,workerEdit.jobPath)));
 let job;
 await env.withSecurityRulesDisabled(async context=>{job=(await getDoc(doc(context.firestore(),workerEdit.jobPath))).data();});
 const replaceJob=data=>env.withSecurityRulesDisabled(context=>setDoc(doc(context.firestore(),workerEdit.jobPath),data));
 for(const changed of [{phase:'decision'},{submission:Timestamp.fromMillis(1)},{proposalId:'obsolete'},
     {patch:finalPatch},{revision:0},{basis:'e'.repeat(64)}]){
   await replaceJob({...job,...changed});
   await assertFails(workerEdit.edit(a));
 }
 await replaceJob(job);
 await assertSucceeds(workerEdit.edit(a),'reporter edits a current worker proposal with 20 choices and five references');
 await workerEdit.verify();
 const privateEdit=await editable('pdf-0322',{uid:'legacy'});
 await assertFails(privateEdit.edit(legacy));
 await env.withSecurityRulesDisabled(context=>setDoc(doc(context.firestore(),'talkProfiles/legacy'),{name:'기존학생'}));
 await assertFails(privateEdit.edit(legacy,{change:{reporterName:'기존학생'}}));
 await assertSucceeds(privateEdit.edit(legacy),'legacy reporter with a profile edits without making their identity public');
 await privateEdit.verify();
 for(const worker of [true,false]){
   const t=await editable(worker?'pdf-0323':'pdf-0324',{worker});
   for(const db of [b,admin,guest,nonGoogle])await assertFails(updateDoc(doc(db,t.ref),handoff));
   for(const change of [{proposal:deleteField()},{message:'변조'},{automation:{phase:'admin',flag:true}},
       {status:'resolved'},{moderatorNote:'fake'},{updatedAt:Timestamp.fromMillis(1)}])
     await assertFails(updateDoc(doc(a,t.ref),{...handoff,...change}));
   await assertSucceeds(updateDoc(doc(a,t.ref),handoff),'reporter hands off an active '+(worker?'worker':'administrator')+' proposal');
   const handed=(await getDoc(doc(a,t.ref))).data();
   if(handed.proposal.id!==t.p.id||handed.status!=='reviewing'||handed.automation.phase!=='admin'||
      (await getDoc(doc(guest,t.path))).exists())throw Error('Handoff must retain the offer and publish nothing');
   await assertFails(updateDoc(doc(a,t.ref),handoff));
   await assertFails(t.edit(b,{actor:'stranger'}));
   await assertFails(t.edit(a,{preview:{id:require('node:crypto').randomUUID()}}));
   await assertFails(t.post(a));
   await assertFails(t.edit(a,{receipt:{moderatorNote:note}}));
   await assertFails(t.edit(a,{draft:patch}));
   if(worker){
     await assertSucceeds(t.edit(a,{draft:patch,receipt:{moderatorNote:note}}),'reporter approves an unchanged handoff');
     await t.verify(t.p.id,patch);
   }else{
     await assertSucceeds(t.edit(a),'reporter edits an administrator proposal after handing it off');
     await t.verify();
   }
 }
 const voted=await editable('pdf-0325',{worker:true});
 await assertSucceeds(updateDoc(doc(a,voted.ref),{vote:'O',voteId:voted.p.id,votedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 await assertFails(voted.edit(a));
 await assertFails(updateDoc(doc(a,voted.ref),handoff));
 const requested=await editable('pdf-0326');
 await assertSucceeds(updateDoc(doc(a,requested.ref),accept));
 await assertFails(requested.edit(a));
 await assertFails(updateDoc(doc(a,requested.ref),handoff));
 const outdated=await editable('pdf-0327');
 await assertSucceeds(publish(a,{...community,no:'pdf-0327'},'reporter',true,outdated.path));
 await assertFails(outdated.edit(a,{change:{revision:2},receipt:{appliedRevision:2},preview:{revision:1}}));
 await assertSucceeds(updateDoc(doc(a,outdated.ref),handoff),'stale proposals can be handed to an administrator');
 await assertFails(outdated.edit(a,{change:{revision:2},receipt:{appliedRevision:2},preview:{revision:1}}));
 // The worker can enter decision without an offer or retain an obsolete draft.
 // A fresh decision must not inherit an old proposal ID, patch, or vote.
 async function decision(no,{retained=false,revision=0}={}){
   const t=await editable(no,{worker:true,revision});
   const id=require('node:crypto').randomUUID(),reviewPath=t.ref.replace('reports/','reportReviews/');
   let lastSubmittedAt;
   await env.withSecurityRulesDisabled(async context=>{
     const db=context.firestore(),ref=doc(db,t.ref);
     lastSubmittedAt=(await getDoc(ref)).data().lastSubmittedAt;
     await updateDoc(ref,{automation:{phase:'decision'},suggestion:patch,
       ...(retained?{vote:'X',voteId:t.p.id,votedAt:serverTimestamp()}:{proposal:deleteField()})});
     await setDoc(doc(db,t.jobPath),{phase:'decision',submission:lastSubmittedAt});
     await setDoc(doc(db,reviewPath),{state:'pending',lastSubmittedAt});
   });
   const post=(db=a,{preview={},receipt={},...rest}={})=>t.edit(db,{...rest,
     preview:{id,beforeAnswerMode:revision?'replace':'keep',...preview},
     receipt:{vote:deleteField(),voteId:deleteField(),votedAt:deleteField(),...receipt}});
   const review=fields=>env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),reviewPath),fields));
   return {...t,post,review,lastSubmittedAt,id};
 }
 const cropDecision=await decision('pdf-0316',{revision:1});
 await assertSucceeds(cropDecision.post(a,{draft:cropOnly,preview:{beforeFigure:[]}}),
   'fresh decision changes only the active crop');
 await cropDecision.verify(cropDecision.id,cropOnly);
 const fresh=await decision('pdf-0310');
 for(const [db,actor] of [[b,'stranger'],[admin,'editor'],[nonGoogle,'reporter'],[guest,'reporter']])
   await assertFails(fresh.post(db,{actor}));
 for(const skip of ['history','correction','report'])await assertFails(fresh.post(a,{skip}));
 await assertFails(updateDoc(doc(a,fresh.ref),handoff));
 await assertFails(fresh.post(a,{receipt:{moderatorNote:note}}));
 await assertFails(fresh.post(a,{receipt:{adminReviewed:true}}));
 await assertFails(fresh.post(a,{receipt:{reporterEdited:false}}));
 await assertFails(fresh.post(a,{change:{reporterName:'다른학생'}}));
 await assertFails(fresh.post(a,{preview:{revision:1}}));
 await assertFails(fresh.post(a,{preview:{stem:'다른 발문?'}}));
 await assertFails(fresh.post(a,{meta:{reportId:id}}));
 await assertFails(fresh.post(a,{draft:{...finalPatch,answers:[21]}}));
 await fresh.review({state:'requested'});
 await assertFails(fresh.post());
 await fresh.review({state:'pending',lastSubmittedAt:Timestamp.fromMillis(0)});
 await assertFails(fresh.post());
 await fresh.review({lastSubmittedAt:fresh.lastSubmittedAt});
 await assertSucceeds(fresh.post(a,{draft:{...finalPatch,figure:corner},preview:{beforeFigure:[]}}),
   'new decision with no prior offer, 20 choices, five references and a figure');
 await fresh.verify(fresh.id);
 await assertFails(fresh.post());
 const retained=await decision('pdf-0311',{retained:true,revision:1});
 await assertFails(retained.post(a,{preview:{id:retained.p.id}}));
 await assertFails(retained.post(a,{draft:patch}));
 await assertFails(retained.post(a,{receipt:{vote:'X',voteId:retained.p.id,votedAt:serverTimestamp()}}));
 for(const preview of [{beforeStem:'과거 질문?'},{beforeAnswers:[2]},{before:'다른 해설'},
   {beforeChoices:['다른 보기']},{beforeAnswerMode:'keep'},{basis:'c'.repeat(64)}])
   await assertFails(retained.post(a,{preview}));
 await assertSucceeds(retained.post(),'new decision replaces a stale draft and vote against the latest published version');
 await retained.verify(retained.id);
 const revoked=await adminFixture('pdf-0347');
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore();
   await setDoc(doc(db,'reportLimits/reporter'),{lastSubmittedAt:Timestamp.fromMillis(0)});
   await deleteDoc(doc(db,'talkProfiles/reporter'));
 });
 await checkIdentity();
 await assertSucceeds(submit(a,{...report,message:'Follow-up report'}));
 await assertFails(deleteDoc(doc(admin,rp)));await assertFails(getDoc(doc(b,'reportLimits/reporter')));
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'admins/editor'),{active:false});});
 await assertFails(publish(admin,{...value,revision:3}));
 await assertFails(revoked.commit());
 console.log('Content rules passed: account review isolation and revisions, direct edits, follow-ups, reporter approvals, final edits and handoffs, administrator publication, immutable history, validation and revocation.');
 }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exit(1);});
