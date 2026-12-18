'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../content-core.js');
const {decideWith}=require('../tools/review-worker/codex.cjs');
const q={stem:'찾으세요.',choices:['A','B'],answer:[1],
  originalQuestionText:'찾으세요. A B C',originalAnswerText:'정답을 참조하세요.'};
const task={q,category:'문제·선지',message:'[원문 대조] 보기가 누락됐습니다.',followUp:'세 번째 보기가 없습니다.'};
const draft={decision:'fix',before:'',after:'',medical:false,reason:'누락된 보기 복원',stem:'',
  choices:['A','B','C'],stemMissing:false,ungraded:false,answers:[3]};
const yes=async()=>true;
const links=['https://who.int/','https://cdc.gov/'];
const input=prompt=>JSON.parse(prompt.split('\n').at(-1));
const model=d=>async(_,s)=>s.properties.agree?{agree:true,answers:d.answers,medical:false,evidence:[]}:d;

test('the reviewer sees the proposed full item and the new answer, without private follow-up text',async()=>{
  const run=async(prompt,schema,search)=>{
    const data=input(prompt);
    if(!schema.properties.agree){
      assert.equal(data.followUp,task.followUp);
      assert.ok(schema.properties.stem&&schema.properties.choices&&schema.properties.ungraded);
      return draft;
    }
    assert.equal(search,true);assert.ok(!prompt.includes(task.followUp));
    assert.equal(data.proposed.stem,q.stem);assert.deepEqual(data.proposed.choices,draft.choices);
    assert.deepEqual(data.proposed.answers,[3]);assert.equal(data.proposed.explanation,q.originalAnswerText);
    return {agree:true,answers:[3],medical:true,evidence:[]};
  };
  const result=await decideWith(run,async()=>links)(task,yes);
  assert.equal(result.patch.answerMode,'replace');assert.deepEqual(result.patch.answers,[3]);
  assert.deepEqual(result.patch.choices,draft.choices);assert.equal(result.patch.explanation,q.originalAnswerText);
  const blocked=await decideWith(run,async()=>links.slice(0,1))(task,yes);
  assert.ok(!blocked.patch);
});

test('a later explanation correction preserves the active stem, choices and grading',async()=>{
  const old={stem:'정정된 질문?',choices:['C','D','E'],answerMode:'replace',answers:[3],enabled:true,
    reason:'기존',explanation:'예시 librrary',references:[links[0]]};
  const d={...draft,choices:[],before:'librrary',after:'library',reason:'철자 수정'};
  const run=async(prompt,schema,search)=>{
    const data=input(prompt);
    assert.equal(data.stem,old.stem);assert.deepEqual(data.choices,old.choices);
    assert.deepEqual(data.answer,[3]);assert.equal(search,false);
    return model(d)(prompt,schema);
  };
  const {patch}=await decideWith(run)({...task,old,category:'해설'},yes);
  for(const field of ['stem','choices','answerMode','answers','references'])assert.deepEqual(patch[field],old[field]);
  assert.equal(patch.explanation,'예시 library');
});

test('unverified question text, private text, media reordering and explanation-only fixes are held',async()=>{
  const onlyExplanation={...draft,choices:[],answers:[1],before:'정답',after:'보기'};
  for(const [data,d] of [
    [task,{...draft,stem:'추정한 발문입니다.'}],
    [task,{...draft,choices:['A','B','D']}],
    [task,{...draft,reason:task.followUp}],
    [task,{...draft,stem:'<script>'}],
    [task,{...draft,choices:['A','B','test@example.org']}],
    [task,{...draft,answers:[4]}],
    [{...task,q:{...q,choiceMedia:{1:'a'}}},draft],
    [task,onlyExplanation],
    [task,{...draft,choices:[],answers:[1]}],
    [task,{...draft,ungraded:true}],
    [task,{...draft,ungraded:true,stemMissing:true,answers:[]}]
  ]){
    const result=await decideWith(model(d),async()=>links)(data,yes);
    assert.equal(result.patch,undefined);
  }
});

test('split verifiable alternatives without guessing a missing question or publishing a speculative key',async()=>{
  const item={stem:'A / B / C',choices:[],answer:[],originalAnswerText:'문제가 복원이 안되고 선지랑 그림만 있습니다.'};
  const d={...draft,stemMissing:true,ungraded:true,answers:[]};
  const {patch}=await decideWith(model(d),()=>assert.fail())({...task,q:item},yes);
  assert.equal(patch.stem,C.MISSING_STEM);assert.deepEqual(patch.choices,d.choices);
  assert.equal(patch.answerMode,'ungraded');assert.deepEqual(patch.answers,[]);
  for(const change of [{choices:['A','B']},{answers:[1]},{stem:'정답은?'},{ungraded:false}]){
    const attempt=await decideWith(model({...d,...change}),async()=>links)({...task,q:item},yes);
    assert.ok(!attempt.patch);
  }
});
