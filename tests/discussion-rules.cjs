const fs=require('node:fs'),path=require('node:path');
const {initializeTestEnvironment,assertSucceeds:ok,assertFails:no}=require('@firebase/rules-unit-testing');
const {doc,collection,query,where,limit,getDoc,getDocs,setDoc,updateDoc,deleteDoc,writeBatch,serverTimestamp,Bytes}=require('firebase/firestore');
const assert=require('node:assert/strict');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8')}});
 try{
  await env.clearFirestore();
  const user=(id,provider='google.com')=>env.authenticatedContext(id,{email_verified:true,firebase:{sign_in_provider:provider}}).firestore();
  const a=user('alice'),b=user('bob'),c=user('carol'),guest=env.unauthenticatedContext().firestore(),other=user('other','password');
  const name=(db,uid,name)=>{
   const w=writeBatch(db);
   w.set(doc(db,'talkProfiles',uid),{name});w.set(doc(db,'talkHandles',name.toLowerCase()),{uid});
   return w.commit();
  };
  const id='Aa000000000000000001',second='Aa000000000000000002',thread='ob~1';
  const page=db=>doc(db,'users/alice/handwriting/ob~1');
  const note={body:'[]',clock:4,op:'a'};
  await ok(setDoc(page(a),note));await ok(getDoc(page(a)));
  await no(getDoc(page(b)));await no(getDoc(page(guest)));await no(setDoc(page(b),note));
  await no(setDoc(page(a),{...note,clock:3}));await no(setDoc(page(a),{...note,uid:'alice'}));
  await no(deleteDoc(page(a)));await ok(setDoc(page(a),{...note,body:'',clock:5}));
  const send=(db,uid,key,data={})=>{
   const w=writeBatch(db);
   const r={thread,group:'ob',at:serverTimestamp(),body:'질문',sticker:'',reply:'',author:'',photo:false,up:0,down:0,deleted:false,...data};
   w.set(doc(db,'talkPosts',key),r);
   w.set(doc(db,'talkOwners',key),{uid,thread:r.thread});
   w.set(doc(db,'talkLimits',uid),{at:serverTimestamp(),id:key});
   if(r.photo) w.set(doc(db,'talkImages',key),{jpeg:Bytes.fromUint8Array(new Uint8Array(300000))});
   return w.commit();
  };
  await no(name(other,'other','비회원'));
  await no(name(a,'alice','익명'));
  await no(name(a,'alice','관리자'));
  await no(name(a,'alice','관리자123'));
  await no(name(a,'alice','Admin'));
  const manager=user('manager');
  const role=active=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'admins/manager'),{active}));
  await role(false);await no(name(manager,'manager','관리자'));
  await role(true);
  await no(name(manager,'manager','익명'));
  await ok(name(manager,'manager','관리자'));
  await no(name(manager,'manager','다른이름'));
  await role(false);
  await no(send(manager,'manager','Am000000000000000001',{author:'관리자'}));
  await role(true);
  await ok(send(manager,'manager','Am000000000000000001',{author:'관리자',thread:'ob~2'}));
  await no(send(a,'alice',id));
  await ok(name(a,'alice','UserA'));
  await no(send(a,'alice',id,{author:'관리자'}));
  await no(name(a,'alice','두번째'));
  await no(name(b,'bob','USERA'));
  await ok(name(b,'bob','다른이'));
  const purchase=(db,uid,credit,code)=>{
   const w=writeBatch(db);
   w.set(doc(db,'talkInventory',uid,'stickers',code),{credit});
   w.set(doc(db,'talkInventory',uid,'spent',credit),{sticker:code});
   return w.commit();
  };
  const report=(key)=>{
   const w=writeBatch(a);
   w.set(doc(a,'reports','alice~ob~'+key),{uid:'alice',sid:'ob',no:key,category:'해설',status:'open',moderatorNote:'',message:'확인 요청',updatedAt:serverTimestamp(),lastSubmittedAt:serverTimestamp()});
   w.set(doc(a,'reportLimits','alice'),{lastSubmittedAt:serverTimestamp()});
   return w.commit();
  };
  await no(report('999999'));await ok(report('1'));
  await no(purchase(b,'bob','ob~1','Pepega'));
  await no(purchase(a,'alice','ob~1','peepoHappy'));
  await no(setDoc(doc(a,'talkInventory/alice/stickers/Pepega'),{credit:'ob~1'}));
  await no(send(a,'alice',id,{sticker:'Pepega'}));
  await ok(purchase(a,'alice','ob~1','Pepega'));
  await no(getDoc(doc(b,'talkInventory/alice/stickers/Pepega')));
  await no(purchase(a,'alice','ob~1','monkaS'));
  await no(deleteDoc(doc(a,'talkInventory/alice/spent/ob~1')));
  await no(send(a,'alice',id,{author:'다른이'}));
  await no(send(a,'alice',id,{uid:'alice'}));
  await ok(send(a,'alice',id,{photo:true,sticker:'Pepega'}));
  await no(send(a,'alice',second));
  await no(send(b,'bob',second,{reply:id,thread:'ob~2'}));
  await ok(send(b,'bob',second,{author:'다른이',reply:id}));
  for(const db of [other,guest]){
   await no(getDoc(doc(db,'talkPosts',id)));await no(getDoc(doc(db,'talkImages',id)));
  }
  await ok(getDoc(doc(b,'talkImages',id)));
  await no(getDoc(doc(b,'talkOwners',id)));
  await no(getDoc(doc(b,'talkProfiles','alice')));
  await no(getDoc(doc(b,'talkHandles','usera')));
  const read=await ok(getDocs(query(collection(b,'talkPosts'),where('thread','==',thread),limit(60))));
  assert.equal(read.size,2);assert.equal(read.docs[0].data().author,'');assert(!('uid' in read.docs[0].data()));
  const rate=(db,uid,value,up,down)=>{
   const w=writeBatch(db);
   w.set(doc(db,'talkVotes',uid,'items',id),{thread,value});
   w.update(doc(db,'talkPosts',id),{up,down});return w.commit();
  };
  await no(rate(a,'alice',1,1,0));
  await no(updateDoc(doc(b,'talkPosts',id),{up:3}));
  await ok(rate(b,'bob',1,1,0));
  await no(rate(b,'bob',1,2,0));
  await no(rate(c,'carol',-1,0,1));
  await no(getDoc(doc(c,'talkVotes','bob','items',id)));
  await ok(rate(b,'bob',-1,0,1));
  await ok(rate(b,'bob',0,0,0));
  await no(deleteDoc(doc(a,'talkImages',id)));
  const remove=db=>{
    const w=writeBatch(db);
    w.update(doc(db,'talkPosts',id),{body:'',photo:false,author:'',sticker:'',deleted:true});
    w.delete(doc(db,'talkImages',id));return w.commit();
  };
  await no(remove(b));await ok(remove(a));
  await no(getDoc(doc(b,'talkImages',id)));
  await no(rate(b,'bob',1,1,0));
  console.log('Private identity, image access, one-time handles, replies, votes, ownership and deletion passed');
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
