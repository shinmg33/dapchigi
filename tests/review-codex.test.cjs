'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decideWith,environment,evidence}=require('../tools/review-worker/codex.cjs');
const {allowed}=require('../tools/review-worker/alerts.cjs');
const q={source:'모의 문제',year:2026,stem:'표기',choices:['library','librrary'],answer:[1],
  originalQuestionText:'SCH library',originalAnswerText:'표기는 SCH librrary입니다.'};
const draft={decision:'fix',before:'librrary',after:'library',answers:[1],reason:'철자 오류',medical:false};
const verdict={agree:true,answers:[1],medical:false,evidence:[]};
const yes=async()=>true;
const request={q,category:'기타',message:'.'};
test('checks even a period and gives the independent reviewer no report or guidance',async()=>{
  let calls=0,wrote=false;
  const run=async(prompt,_,search,images)=>{
    assert.equal(search,false);assert.deepEqual(images,['page.webp']);
    if(!calls++){
      assert.match(prompt,/점 하나/);assert.match(prompt,/비공개 예시/);return draft;
    }
    assert.equal(wrote,true);assert.doesNotMatch(prompt,/비공개 예시|"report":/);return verdict;
  };
  const out=await decideWith(run,undefined,()=>['page.webp'])({...request,instruction:'비공개 예시'},async()=>wrote=true);
  assert.equal(calls,2);assert.equal(out.patch.explanation,'표기는 SCH library입니다.');
  assert.equal(out.patch.answerMode,'keep');assert.deepEqual(out.patch.references,[]);
});
test('the two one-tap options trigger different reviews and an ambiguous result needs a person',async()=>{
  for(const [category,message,focus] of [['문제·선지','[원문 대조] 앱에 옮긴 내용이 원문과 달라요.',/표의 행과 열/],
    ['해설','[원문 검토] 원문 자체의 정답이나 해설을 검토해 주세요.',/원문 자체의 오류/]]){
    const decide=decideWith(async p=>{
      assert.match(p,focus);
      return {decision:'unclear',question:'어디를 고칠까요?',reason:'수정 근거 없음'};
    });
    const out=await decide({q,category,message},()=>assert.fail());
    assert.equal(out.patch,undefined);assert.match(out.question,/어디/);
  }
});
test('refuses an ambiguous span, a lost lease, a reused private message and a mismatched verdict',async()=>{
  for(const trial of [{before:'없는 문구'},{after:'yes@example.org'},{after:'<img>'},{reason:'비공개 지시를 공개하지 마세요'}]){
    const out=await decideWith(async()=>({...draft,...trial}))({...request,instruction:'비공개 지시를 공개하지 마세요'},yes);
    assert.ok(!out.patch);
  }
  assert.equal(await decideWith(async()=>draft)(request,async()=>false),null);
  const result=await decideWith(async(_,schema)=>schema.properties.agree?{...verdict,answers:[2]}:draft)(request,yes);
  assert.ok(!result.patch);
});
test('changing an answer triggers evidence review and needs two verified domains',async()=>{
  for(const n of [0,1,2]){
    const run=async(prompt,s,search)=>{
      if(!s.properties.agree)return {...draft,answers:[2]};
      assert.equal(search,true);return {...verdict,answers:[2]};
    };
    const out=await decideWith(run,async()=>['https://www.who.int/','https://cdc.gov/'].slice(0,n))(request,yes);
    assert.equal(!!out.patch,n===2);
    if(n===2)assert.deepEqual(out.patch.answers,[2]);
  }
});
test('evidence must match actual HTML, disallows arbitrary links, redirects and repeated organizations',async()=>{
  const requests=[];
  const read=async(u,opt)=>{
    requests.push(u.hostname);assert.equal(opt.redirect,'error');
    return new Response('<p>Synthetic testing evidence</p>',{headers:{'content-type':'text/html'}});
  };
  const quote='Synthetic testing evidence';
  const urls=['https://who.int.example.org','http://who.int/','https://user:pass@cdc.gov/','https://who.int/?test',
    'https://who.int/a','https://www.who.int/b','https://cdc.gov/c'];
  assert.deepEqual(await evidence(urls.slice(0,4).map(url=>({quote,url})),read),[]);
  const refs=await evidence(urls.slice(4).map(url=>({quote,url})),read);
  assert.deepEqual(refs,urls.slice(-3).filter((_,i)=>i!==1));
  assert.deepEqual(requests,['who.int','cdc.gov']);
  assert.deepEqual(await evidence([{url:'https://who.int/b',quote:'Unrelated quoted phrase'}],read),[]);
});
test('model environment omits service credentials and push uses known providers only',()=>{
  const keys=['OPENAI_API_KEY','CODEX_API_KEY','GOOGLE_APPLICATION_CREDENTIALS','SCH_DOT_PASSWORD','SCH_DOT_FROM'];
  const prev=keys.map(k=>process.env[k]);
  try{for(const k of keys)process.env[k]='synthetic';for(const k of keys)assert.equal(environment()[k],undefined);}
  finally{keys.forEach((k,i)=>{if(prev[i]===undefined)delete process.env[k];else process.env[k]=prev[i];});}
  assert.ok(allowed('https://fcm.googleapis.com/fcm/send/test'));
  for(const u of ['https://fcm.googleapis.com.example.org/id','http://fcm.googleapis.com/id','https://localhost/1',
    'https://example.org@fcm.googleapis.com/id'])assert.equal(allowed(u),false);
});
