'use strict';
// Only synthetic data on loopback. Independent browser contexts model PC and tablet.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc,deleteDoc,collection,getDocs}=require('firebase/firestore');
const url=new URL(process.env.SCH_TEST_URL);
assert.equal(url.hostname,'127.0.0.1');
const config={projectId:'demo-dapchigi',apiKey:'fake-api-key',authDomain:'localhost'};
const emulator="auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',8080);";
const login=async id=>{
  const auth=firebase.apps[0].auth();
  if(!auth.emulatorConfig)throw Error('Require local auth emulator');
  const token=JSON.stringify({sub:id,email:id+'@example.test',email_verified:true});
  await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token));
  return auth.currentUser.uid;
};
(async()=>{
  const env=await initializeTestEnvironment({projectId:config.projectId,firestore:{
    host:'127.0.0.1',port:8080,rules:fs.readFileSync('firestore.rules','utf8')}});
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[],id='exam'+Date.now(),pages=[];
  const role=(uid,active)=>env.withSecurityRulesDisabled(async ctx=>{
    const ref=doc(ctx.firestore(),'admins/'+uid);
    if(active)await setDoc(ref,{active:true});else await deleteDoc(ref);
  });
  async function device(local=false){
    const p=await browser.newPage({serviceWorkers:'block',viewport:local?{width:1350,height:950}:{width:810,height:1080}});
    pages.push(p);p.setDefaultTimeout(13000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',d=>d.accept());
    p.on('request',r=>{
      if(new URL(r.url()).hostname!=='127.0.0.1'||(!local&&r.url().includes('/_bank/')))errors.push('Unexpected network target '+new URL(r.url()).pathname);
    });
    const inject=(file,token,code)=>p.route('**/'+file,r=>{
      const body=fs.readFileSync(file,'utf8');
      assert(body.includes(token));
      return r.fulfill({contentType:'application/javascript',body:body.replace(token,token+code)});
    });
    if(local){
      await p.route('**/_bank/exam-config',async r=>{
        const reply=await r.fetch();
        assert(reply.ok());
        assert.deepEqual(Object.keys(await reply.json()).sort(),['apiKey','appId','authDomain','projectId']);
        await r.fulfill({json:config});
      });
      await inject('exam-cloud.js',"auth.languageCode='ko';",emulator+'auth.signInWithPopup=()=>('+login.toString()+')("'+id+'");');
    }else{
      await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',
        body:'window.DAPCHIGI_CLOUD='+JSON.stringify(config)+';'}));
      await inject('content-client.js',"auth.languageCode = 'ko';",emulator);
    }
    await p.goto(local?url.href:url.origin+url.pathname);
    if(!local){
      await p.waitForFunction(()=>window.SCHContent?.auth?.emulatorConfig);
      await p.evaluate(login,id);
    }
    return p;
  }
  const saved=p=>p.locator('#exSaved[data-state="ok"]').waitFor();
  const open=async p=>{
    await p.locator('#accountRows .primary').click();await p.locator('#exReview').waitFor();
    await p.locator('#exCrops img').first().waitFor();
    assert.equal(await p.locator('#exModify').isVisible(),false);
    assert.equal(await p.locator('#exNext').innerText(),'저장 후 닫기');
  };
  try{
    const tablet=await device();
    const uid=await tablet.evaluate(()=>firebase.auth().currentUser.uid);
    await role(uid,true);
    await tablet.locator('#accountShelf').waitFor();
    const pc=await device(true);
    await pc.click('#exam');await pc.setInputFiles('#exFile',process.env.SCH_TEST_PDF);
    await pc.selectOption('#exSubject','pm');await pc.fill('#exYear','2027');
    await pc.fill('#exSource','검토 동기화 시험');await pc.fill('#exCount','3');
    await pc.click('#exNext');await pc.locator('#exLayout').waitFor();
    await pc.click('#exNext');await pc.locator('#exReview').waitFor();
    await pc.fill('#exStem','PC 검토 완료');await pc.click('#exDone');
    await pc.fill('#exStem','PC 검토 중');await pc.click('#exClose');
    await pc.click('#examLogin');
    const sync=pc.locator('#examRows button',{hasText:'계정 동기화'});
    await pc.route('**/_bank/exam-slice',r=>r.abort(),{times:1});
    await sync.click();
    await pc.locator('#accountStatus.bad').waitFor();
    await tablet.locator('#accountRows',{hasText:'전송 미완료'}).waitFor();
    assert.equal(await tablet.locator('#accountRows .primary').count(),0);
    await pc.locator('#examRows button',{hasText:'전송 재시도'}).click();
    await open(tablet);
    assert.equal(await tablet.inputValue('#exStem'),'PC 검토 중');
    assert(await tablet.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.match(await tablet.innerText('#exProgress'),/1 \/ 3/);
    const path='examReviews/'+uid+'/papers';
    let paper;
    await env.withSecurityRulesDisabled(async c=>{
      const db=c.firestore(),all=await getDocs(collection(db,path));
      assert.equal(all.size,1);
      paper=all.docs[0].ref.path;
      const items=await getDocs(collection(db,paper+'/items')),crops=await getDocs(collection(db,paper+'/crops'));
      assert.equal(items.size,3);assert(crops.size>=3);
      for(const row of items.docs){
        const base=JSON.parse(row.data().base);
        for(const r of base.regions)assert.deepEqual(Object.keys(r).sort(),['index','page','role']);
        assert.doesNotMatch(row.data().base,/fixture\.pdf|%PDF-|data:application\/pdf/);
      }
      for(const row of crops.docs){
        const data=row.data();assert.deepEqual(Object.keys(data),['webp']);
        assert.equal(Buffer.from(data.webp.toUint8Array()).subarray(8,12).toString(),'WEBP');
      }
    });
    await open(pc);
    await tablet.fill('#exStem','태블릿에서 수정');await tablet.click('#exDone');await saved(tablet);
    await pc.fill('#exStem','다른 기기의 오래된 입력');
    await pc.locator('#exRetry').waitFor();assert.match(await pc.innerText('#exStatus'),/다른 기기/);
    await pc.click('#exBack');
    await tablet.click('#exRepeatBox summary');
    await tablet.fill('#exReason','태블릿 검토 사유');await saved(tablet);await tablet.close();
    const second=await device();
    await open(second);
    assert.equal(await second.innerText('#exHeading'),'3번 문항');
    assert.equal(await second.inputValue('#exReason'),'태블릿 검토 사유');
    if(process.env.SCH_TEST_BANK){
      await second.click('#exDone');
      const send=()=>second.locator('#intake').getByRole('button',{name:'이 시험지 검증'}).click();
      const result=async ok=>{
        await second.locator('#accountRows').getByText(ok?'시험지 검증 통과':'재출제', {exact:false}).first().waitFor({timeout:40000});
      };
      await send();
      await result(false);
      await second.getByRole('button',{name:'3번 문항 확인',exact:true}).click();
      await second.locator('#exHeading').waitFor();
      assert.equal(await second.innerText('#exHeading'),'3번 문항');
      assert.match(await second.innerText('#exStatus'),/재출제/);
      await second.click('#exRepeatBox summary');
      await second.fill('#exReason','');await second.click('#exDone');
      await send();await result(true);
      await pc.close();
      await second.reload();
      await second.getByRole('button',{name:'등록 내용 확인'}).click();
      assert(await second.locator('#admitCommit').isDisabled());
      await second.check('#admitConsent');await second.click('#admitCommit');
      await second.locator('#accountRows',{hasText:'등록 요청됨'}).waitFor();
      await second.close();
      const resumed=await device();
      await resumed.locator('#accountRows',{hasText:'표준 문항집 등록 완료'}).waitFor({timeout:170000});
      await env.withSecurityRulesDisabled(async c=>{
        const db=c.firestore();
        for(const key of [paper+'/items',paper+'/crops','examAdmissions'])assert((await getDocs(collection(db,key))).empty);
      });
      assert.deepEqual(errors,[]);
      console.log('Remote verification, correction, confirmation, detached registration and cleanup passed.');
      return;
    }
    await role(uid,false);
    await second.locator('#gate').waitFor();
    assert.equal(await second.inputValue('#exStem'),'');
    assert.equal(await second.locator('#exCrops img').count(),0);
    await pc.locator('#accountStatus.bad').waitFor();
    await role(uid,true);
    await pc.click('#examLogin');
    await pc.getByRole('button',{name:'관리자 계정 연결'}).click();
    await pc.locator('#examRows button',{hasText:'PC로 가져오기'}).click();
    await pc.locator('#examRows button',{hasText:'이어서 검토'}).click();
    await pc.locator('#exReview').waitFor();
    assert.equal(await pc.inputValue('#exReason'),'태블릿 검토 사유');
    assert.match(await pc.innerText('#exProgress'),/2 \/ 3/);
    await pc.locator('#exList button').nth(1).click();
    assert.equal(await pc.inputValue('#exStem'),'태블릿에서 수정');
    await pc.click('#exClose');
    await sync.click();
    await pc.locator('#accountRows .primary').waitFor();
    await pc.locator('#accountRows button',{hasText:'계정 사본 삭제'}).click();
    await pc.locator('#examRows button',{hasText:'PC 사본 복원'}).click();
    await pc.locator('#examRows .primary').click();
    await pc.locator('#exReview').waitFor();
    assert.equal(await pc.inputValue('#exStem'),'태블릿에서 수정');
    await pc.click('#exClose');
    await env.withSecurityRulesDisabled(async c=>{
      const db=c.firestore();
      for(const name of [path,paper+'/items',paper+'/crops'])assert((await getDocs(collection(db,name))).empty);
    });
    assert.deepEqual(errors,[]);
    console.log('Verified private PC → tablet → browser → PC review, progress, images, conflicts, revocation and cleanup.');
  }catch(e){
    for(const p of pages)if(!p.isClosed())console.error(await p.locator('#accountInfo,.notice:visible,#examRows').allTextContents());
    console.error(errors);throw e;
  }finally{await browser.close();await env.cleanup();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
