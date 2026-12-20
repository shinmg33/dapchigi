'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decideWith}=require('../tools/review-worker/codex.cjs');
const C=require('../content-core.js');
const src='assets/sources/demo/p0001.webp',other='assets/sources/demo/p0002.webp';
const page={src,page:1,size:[500,1000],rect:[0,0,500,400]};
const answer={...page,rect:[0,500,500,800]};
const q={sid:'example',no:'2',source:'모의 문제',sourceDocument:'sample.pdf',sourcePages:[page],
  sourceAnswerPages:[answer],stem:'기호는?',choices:['가','나'],answer:[1],originalAnswerText:'원문 그대로'};
const request={q,category:'문제·선지',message:'[원문 대조] 해설이 그림형식으로 되어있는데 통째로 잘렸어요.'};
const crop=[1,500,5100,9400,7920],draft={decision:'fix',answerFigure:crop};
const verdict={agree:true,sourceVerified:true,answerFigure:crop};
const yes=async()=>true;
function setup(t){
  const previous=globalThis.DAPCHIGI;
  globalThis.DAPCHIGI={sourceDocuments:{'sample.pdf':{pages:[src,other]}}};
  t.after(()=>{if(previous)globalThis.DAPCHIGI=previous;else delete globalThis.DAPCHIGI;});
}
function decide(first=draft,second=verdict,files=[other,src]){
  return decideWith(async(prompt,schema,search,images)=>{
    assert.equal(search,false);assert.deepEqual(images,[src]);
    assert.ok(schema.properties.answerFigure);assert.ok(!schema.properties.figure);
    const data=JSON.parse(prompt.split('\n').at(-1));
    assert.deepEqual(data.pages,[{image:1,page:1,bounds:[0,5000,10000,8000]}]);
    if(!schema.properties.agree)return first;
    assert.doesNotMatch(prompt,/비공개 추가 확인|"report":/);
    assert.deepEqual(data.proposed,{answerFigure:crop});return second;
  },()=>assert.fail('unexpected search'),()=>files);
}
test('a separate explanation-only draft preserves the approved question image, wording and grading',async t=>{
  setup(t);
  const old={enabled:true,figure:[1,10,10,800,800],answerMode:'replace',answers:[2],stem:'바뀐 문항은?',
    explanation:'기존 해설',references:['https://example.org/'],reason:'기존 수정'};
  for(const message of [request.message,'해설 그림이 빠졌어요','풀이에 있는 표를 복원해 주세요','9번 문제 해설 그림이 안 떠요',
    '[원문 대조] 그림이 빠지거나 잘못 연결됐어요.\n해설이 빠지거나 잘렸어요.']){
    const {patch}=await decide()({...request,old,message,instruction:'비공개 추가 확인'},yes);
    assert.deepEqual(patch.answerFigure,crop);assert.deepEqual(patch.figure,old.figure);
    for(const field of ['stem','explanation','answerMode','answers','references'])assert.deepEqual(patch[field],old[field]);
    const preview=C.comparePatch(q,{...q,...C.effective(q,old)},patch,request.category);
    assert.deepEqual(preview.beforeAnswerFigure,[]);assert.deepEqual(preview.answerFigure,crop);
  }
  assert.equal(await decide()(request,async()=>false),null);
  const plain=await decide()(request,yes);
  assert.equal(plain.patch.figure,undefined);
  assert.deepEqual(plain.patch.answerFigure,crop);
  assert.equal(plain.patch.explanation,q.originalAnswerText);
  assert.equal(plain.patch.answerMode,'keep');
});
test('unavailable, mixed, overlapping or unverifiable answer crops never become question edits',async t=>{
  setup(t);
  for(const change of [{sourceCombined:true},{sourceAnswerPages:[]},{sourceAnswerPages:[{...answer,src:other}]},
    {sourcePages:[{...page,rect:[0,0,500,560]}]}])
    assert.ok(!(await decide()({...request,q:{...q,...change}},yes)).patch);
  assert.ok(!(await decide(draft,verdict,[other])(request,yes)).patch);
  assert.ok(!(await decide()({...request,message:'문제 그림과 해설 그림을 모두 수정'},yes)).patch);
  for(const answerFigure of [[],['hidden'],[2,...crop.slice(1)],[1,500,4999,9400,7920],[1,500,5100,9400,8001]])
    assert.ok(!(await decide({...draft,answerFigure})(request,yes)).patch);
  for(const extra of [{figure:crop},{answers:[2]},{decision:'unclear'}])
    assert.ok(!(await decide({...draft,...extra})(request,yes)).patch);
  for(const extra of [{sourceVerified:false},{agree:false},{answerFigure:[]},{medical:true}])
    assert.ok(!(await decide(draft,{...verdict,...extra})(request,yes)).patch);
});
