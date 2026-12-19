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

const C=require('../content-core.js');
const src='assets/sources/example/p0002.webp',other='assets/sources/example/p0003.webp';
const img='assets/img/example/one.webp';
const page={src,page:2,rect:[0,100,500,600],size:[500,1000]};
const item={...q,sid:'demo',no:'1',sourceDocument:'sample.pdf',sourcePages:[page],images:[img],
  sourceAnswerPages:[{...page,page:3,src:other}],stem:'항목은?',choices:['가','나','다','라'],
  answer:[2],originalQuestionText:'항목은?\n① 가\n② 나\n③ 다\n④ 라',originalAnswerText:'답: 2\n보존할 해설\n⑤ 마'};
const sourceTask={q:item,category:'문제·선지',message:'[원문 대조] 보기가 사라졌어요',instruction:'비공개 추가 지시'};
const restore={...draft,reason:'원문 복원',answers:[2],before:'',after:'',choices:[],stem:'',
  ungraded:false,stemMissing:false,figureAction:'keep',figure:[],shortAnswer:false};
const sourceOK={...verdict,answers:[2],sourceVerified:true};
const sourceImages=[other,'C:\\app\\assets\\sources\\example\\p0002.webp',img];
const parse=prompt=>JSON.parse(prompt.split('\n').at(-1));
function withSource(t){
  const prev=globalThis.DAPCHIGI;
  globalThis.DAPCHIGI={sourceDocuments:{'sample.pdf':{pages:['',src,other]}}};
  t.after(()=>{if(prev)globalThis.DAPCHIGI=prev;else delete globalThis.DAPCHIGI;});
}
function restoreWith(patch,vote={},images=sourceImages){
  return decideWith(async(prompt,schema,search)=>{
    assert.equal(search,false);
    if(!schema.properties.agree)return {...restore,...patch};
    assert.ok(schema.properties.sourceVerified);
    assert.doesNotMatch(prompt,/비공개 추가 지시|"report":|"candidate":/);
    return {...sourceOK,...vote};
  },()=>assert.fail('no external search for source restoration'),()=>images);
}
test('moves a detached fifth option, hides a verified unrelated image, and compares the exact draft before approval',async t=>{
  withSource(t);
  let seen=0;
  const choices=[...item.choices,'마'];
  const run=async(prompt,schema,search,images)=>{
    seen++;assert.equal(search,false);assert.deepEqual(images,sourceImages);
    const data=parse(prompt);
    assert.deepEqual(data.pages,[{page:2,image:2,bounds:[0,1000,10000,6000]}]);
    assert.deepEqual(data.currentImages,[3]);
    if(!schema.properties.agree){
      assert.deepEqual(data.candidate.choices,choices);
      assert.equal(data.candidate.before,'⑤ 마');
      return {...restore,choices,before:'⑤ 마',figureAction:'hide'};
    }
    assert.ok(schema.properties.sourceVerified);
    assert.deepEqual(data.proposed.choices,choices);assert.deepEqual(data.proposed.figure,['hidden']);
    assert.equal(data.proposed.explanation,'답: 2\n보존할 해설');
    assert.doesNotMatch(prompt,/비공개 추가 지시|"report":|"candidate":/);
    return sourceOK;
  };
  const {patch}=await decideWith(run,()=>assert.fail(),()=>sourceImages)(sourceTask,yes);
  assert.equal(seen,2);assert.equal(patch.answerMode,'replace');assert.deepEqual(patch.answers,[2]);
  const current={...item,...C.effective(item,null)};
  const result=C.comparePatch(item,current,patch,sourceTask.category);
  assert.deepEqual(result.beforeFigure,[]);assert.deepEqual(result.figure,['hidden']);
  assert.deepEqual(result.beforeChoices,item.choices);assert.deepEqual(result.choices,choices);
  assert.equal(result.before,item.originalAnswerText);assert.equal(result.explanation,'답: 2\n보존할 해설');
  for(const invalid of [{before:'보존할 해설'},{before:'⑤ 마',choices:[...item.choices,'바']}])
    assert.ok(!(await restoreWith({choices,...invalid})(sourceTask,yes)).patch);
  assert.ok(!(await restoreWith({figureAction:'hide'},{},[src])(sourceTask,yes)).patch);
  const kept=await restoreWith({choices})(sourceTask,yes);
  assert.equal(kept.patch.explanation,result.explanation);assert.equal(kept.patch.figure,undefined);
});
test('crop is a bounded, attached, independently checked source region only, and is preserved across later transcription edits',async t=>{
  withSource(t);
  const figure=[2,100,1400,9000,5400],crop={figureAction:'crop',figure};
  const {patch}=await restoreWith(crop)(sourceTask,yes);
  assert.deepEqual(patch.figure,figure);assert.equal(patch.answerMode,'keep');
  assert.equal(patch.explanation,item.originalAnswerText);
  const current={...sourceTask,old:{...patch,enabled:true}};
  const stem='표를 보시오. / 이름 | 값 / 가 | 2 / 항목은?';
  const edited=await restoreWith({stem})(current,yes);
  assert.equal(edited.patch.stem,stem);assert.deepEqual(edited.patch.figure,figure);
  assert.deepEqual((await restoreWith({figureAction:'reset'})(current,yes)).patch.figure,[]);
  const newer=[2,500,1550,9550,5900];
  assert.deepEqual((await restoreWith({...crop,figure:newer})(current,yes)).patch.figure,newer);
  for(const invalid of [[3,...figure.slice(1)],[2,0,0,10000,10000],[2,400,1400,420,6000],
    [2,500,1300,9000,6001],[2,500.5,1200,9000,5000],[],['hidden'],['https://example.com']])
    assert.ok(!(await restoreWith({...crop,figure:invalid})(sourceTask,yes)).patch);
  for(const vote of [{agree:false},{medical:true},{sourceVerified:false},{sourceVerified:undefined},{answers:[1]}])
    assert.ok(!(await restoreWith(crop,vote)(sourceTask,yes)).patch);
  assert.ok(!(await restoreWith(crop,{},[other,img])(sourceTask,yes)).patch);
  assert.ok(!(await restoreWith(crop)({...sourceTask,q:{...item,sourcePages:[{src,page:2}]}},yes)).patch);
  assert.ok(!(await restoreWith(crop)({...sourceTask,message:'띄어쓰기 오류'},yes)).patch);
});
test('short-answer conversion moves exact rows into the stem and formula into the explanation only with matching raw source',async t=>{
  withSource(t);
  const rows=['가 | 2 | 10','나 | 4 | 10'],calc=['RR = 4/10 / 2/10','= 2'];
  const stem='계산하시오. / 구분 | 값 | 계';
  const table={...item,source:'모의 시험 / 주1번',stem,choices:[...rows,...calc],
    originalAnswerText:'답 2',originalQuestionText:[stem.replace(' / ','\n'),...rows,...calc].join('\n')};
  const change={shortAnswer:true,answers:[],ungraded:true,stem:[stem,...rows].join(' / ')};
  const apply=(q=table,extra={})=>restoreWith({...change,...extra},{answers:[]})({...sourceTask,q},yes);
  const {patch}=await apply();
  assert.equal(patch.stem,change.stem);assert.deepEqual(patch.choices,[]);
  assert.equal(patch.answerMode,'ungraded');assert.deepEqual(patch.answers,[]);
  assert.equal(patch.explanation,calc.join('\n')+'\n\n답 2');
  for(const invalid of [{source:'모의 시험 / 1번'},{originalAnswerText:'답 3'},{manualReview:true},
    {choices:['가','나','다','라']},{originalQuestionText:'별개의 표'},{sourcePages:[]}])
    assert.ok(!(await apply({...table,...invalid})).patch);
  for(const invalid of [{stem:change.stem.replace('2','3')},{choices:['가','나']},{ungraded:false},{answers:[2]}])
    assert.ok(!(await apply(table,invalid)).patch);
});
test('restoring a choice cannot silently change the keyed text or remove a manual grading flag',async t=>{
  withSource(t);
  const run=async(_,schema,search)=>{
    if(!schema.properties.agree)return {...restore,choices:['가','바','다','라']};
    assert.equal(search,true);return sourceOK;
  };
  assert.ok(!(await decideWith(run,async()=>[],()=>sourceImages)(sourceTask,yes)).patch);
  const flagged={...sourceTask,q:{...item,manualReview:true}};
  assert.ok(!(await restoreWith({choices:[...item.choices,'마']})(flagged,yes)).patch);
  const noImage={...sourceTask,q:{...item,sourcePages:[],originalQuestionText:'항목은?\n가 나 다 라 마'}};
  assert.ok((await restoreWith({choices:[...item.choices,'마']},{},[])(noImage,yes)).patch);
  assert.ok(!(await restoreWith({choices:[...item.choices,'바']},{},[])(noImage,yes)).patch);
  assert.ok(!(await restoreWith({choices:item.choices.slice(0,3)},{},[])(noImage,yes)).patch);
  const withRefs=async(_,schema,search)=>{
    if(!schema.properties.agree)return {...restore,choices:['가','바','다','라']};
    assert.equal(search,true);assert.ok(schema.properties.sourceVerified);
    return {...sourceOK,medical:true,sourceVerified:false};
  };
  assert.ok(!(await decideWith(withRefs,async()=>['https://who.int/','https://cdc.gov/'],
    ()=>sourceImages)(sourceTask,yes)).patch);
});
