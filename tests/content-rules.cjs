const fs=require('node:fs'),path=require('node:path');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,collection,query,where,deleteDoc,writeBatch,serverTimestamp,Timestamp,setLogLevel}=require('firebase/firestore');
setLogLevel('silent');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8')}});
 try{
 const google={email_verified:true,firebase:{sign_in_provider:'google.com'}};
 const admin=env.authenticatedContext('editor',google).firestore(),a=env.authenticatedContext('reporter',google).firestore(),b=env.authenticatedContext('stranger',google).firestore(),unverified=env.authenticatedContext('unverified',{...google,email_verified:false}).firestore(),guest=env.unauthenticatedContext().firestore();
 const nonGoogle=env.authenticatedContext('reporter',{email_verified:true,firebase:{sign_in_provider:'password'}}).firestore();
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'admins/editor'),{active:true});});
 const key='an~test-review',p=`corrections/${key}`;
 const value={sid:'an',no:'test-review',basis:'a'.repeat(64),explanation:'Reviewed source',reason:'Source contradiction',references:['https://example.com/evidence'],answerMode:'replace',answers:[2],enabled:true,revision:1,updatedAt:serverTimestamp()};
 function publish(db,data=value,actor='editor',history=true){const batch=writeBatch(db);batch.set(doc(db,p),data);if(history)batch.set(doc(db,`${p}/history/${data.revision}`),{correction:data,editorUid:actor,updatedAt:serverTimestamp()});return batch.commit();}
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
 const report={uid:'reporter',reporterName:'테스트학생',sid:'an',no:'pdf-0340',category:'해설',message:'Please review the source.',status:'open',moderatorNote:'',lastSubmittedAt:serverTimestamp(),updatedAt:serverTimestamp()},rp='reports/reporter~an~pdf-0340';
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
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'talkProfiles/unverified'),{name:report.reporterName});});
 await assertFails(submit(a,{...report,no:'test-review'},true,'reports/reporter~an~test-review'));
 await assertFails(submit(guest));await assertFails(submit(b));await assertFails(submit(a,report,false));await assertFails(submit(unverified,{...report,uid:'unverified'},true,'reports/unverified~an~pdf-0340'));
 await assertFails(submit(a,{...report,status:'resolved'}));await assertFails(submit(a,{...report,message:'x'.repeat(4001)}));await assertFails(submit(a,{...report,category:'forged'}));
 await assertSucceeds(submit(a));await assertFails(submit(a,{...report,message:'Immediate repeated submission'}));
 await assertSucceeds(getDoc(doc(a,rp)));await assertSucceeds(getDoc(doc(admin,rp)));await assertFails(getDoc(doc(b,rp)));await assertFails(getDoc(doc(guest,rp)));
 await assertSucceeds(getDocs(query(collection(a,'reports'),where('uid','==','reporter'))));await assertFails(getDocs(collection(a,'reports')));await assertSucceeds(getDocs(collection(admin,'reports')));
 const batch=writeBatch(admin);batch.update(doc(admin,rp),{status:'resolved',moderatorNote:'Corrected.',updatedAt:serverTimestamp()});await assertSucceeds(batch.commit());
 const forged=writeBatch(admin);forged.update(doc(admin,rp),{message:'Change the reporter words',updatedAt:serverTimestamp()});await assertFails(forged.commit());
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
 console.log('Content rules passed: public corrections, private reports, verified nicknames, admin roles, atomic immutable history, rate limit, validation, moderation and revocation.');
 }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exit(1);});
