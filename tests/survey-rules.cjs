'use strict';
// npx firebase emulators:exec --only database --project demo-dapchigi "node tests/survey-rules.cjs"
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {serverTimestamp}=require('firebase/database');

(async()=>{
  const address=process.env.FIREBASE_DATABASE_EMULATOR_HOST||'127.0.0.1:9000';
  const match=/^(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)$/.exec(address);
  assert.ok(match,'Use a local Realtime Database emulator');
  const env=await initializeTestEnvironment({
    projectId:'demo-dapchigi',
    database:{host:address.slice(0,address.lastIndexOf(':')),port:Number(match[1]),
      rules:fs.readFileSync(path.join(__dirname,'../database.rules.json'),'utf8')}
  });
  try{
    await env.clearDatabase();
    await env.withSecurityRulesDisabled(async c=>{
      await c.database().ref('surveyAdmins').set({editor:true,disabled:false,unchecked:true});
    });
    const member=(uid,verified=true)=>env.authenticatedContext(uid,{
      email_verified:verified,firebase:{sign_in_provider:'google.com'}
    }).database();
    const alice=member('alice'),bob=member('bob'),editor=member('editor');
    const unchecked=member('unchecked',false),guest=env.unauthenticatedContext().database();
    const all=db=>db.ref('examSurvey2026');
    const record=(db,id)=>all(db).child(id);
    const list=(db,count=26)=>all(db).orderByChild('submittedAt').limitToLast(count);
    const read=q=>q.once('value');
    const answer=(fields={})=>({feature:'모바일 검색',inconvenience:'',submittedAt:serverTimestamp(),...fields});

    for(const db of [guest,unchecked]){
      await assertFails(read(record(db,'unchecked')));
      await assertFails(record(db,'unchecked').set(answer()));
      await assertFails(read(list(db)));
    }
    for(const db of [alice,editor]){
      await assertFails(db.ref('surveyAdmins/alice').set(true));
      await assertFails(db.ref('surveyAdmins/editor').remove());
      await assertFails(db.ref('unrelated').set('test'));
      await assertFails(read(db.ref('unrelated')));
    }
    await assertFails(record(bob,'alice').set(answer()));
    await assertFails(all(alice).set({alice:answer()}));
    const own=record(alice,'alice');
    assert.equal((await assertSucceeds(read(own))).exists(),false);
    for(const bad of [
      answer({feature:''}),answer({feature:' \t ',inconvenience:'\n '}),
      answer({feature:'a'.repeat(1001)}),answer({inconvenience:'a'.repeat(1001)}),
      answer({feature:false}),answer({inconvenience:{nested:'text'}}),
      answer({submittedAt:1}),answer({submittedAt:'now'}),answer({uid:'alice'}),
      {feature:'test',inconvenience:''},{feature:'test',submittedAt:serverTimestamp()},
      {inconvenience:'test',submittedAt:serverTimestamp()}
    ])await assertFails(own.set(bad));

    await assertSucceeds(own.set(answer({feature:'a'.repeat(1000)})));
    const saved=(await assertSucceeds(read(own))).val();
    assert.equal(saved.feature.length,1000);
    assert.ok(Number.isSafeInteger(saved.submittedAt));
    await assertFails(own.set(answer()));
    await assertFails(own.update({inconvenience:'edited'}));
    await assertFails(own.remove());
    await assertFails(record(editor,'alice').remove());
    await assertFails(read(record(bob,'alice')));
    await assertFails(read(record(editor,'alice')));
    await assertSucceeds(record(bob,'bob').set(answer({feature:'',inconvenience:'b'.repeat(1000)})));
    assert.deepEqual((await read(own)).val(),saved);

    for(const db of [alice,bob,member('disabled'),editor]){
      await assertFails(read(all(db)));
      await assertFails(read(all(db).orderByChild('submittedAt')));
      await assertFails(read(all(db).limitToLast(26)));
      await assertFails(read(list(db,27)));
      await assertFails(read(all(db).orderByChild('submittedAt').limitToFirst(26)));
      if(db!==editor)await assertFails(read(list(db)));
    }
    const responses=await assertSucceeds(read(list(editor)));
    assert.equal(responses.numChildren(),2);
    assert.deepEqual(responses.child('alice').val(),saved);
    assert.equal(responses.child('bob/inconvenience').val().length,1000);
    console.log('Survey create-once, validation, owner privacy and restricted administrator queries passed.');
  }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
