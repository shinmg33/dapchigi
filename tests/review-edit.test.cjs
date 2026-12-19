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

const spaced={...q,stem:'투 여 4시간 후 활 력징후를 측정했다. (정상 4-7 mg/dL) 이었다. 다음은?',
  originalAnswerText:'기존 해설 유지',originalQuestionText:''};
const spacingTask={q:spaced,category:'기타',message:'띄어쓰기 고쳐주세요'};
const joined='투여 4시간 후 활력징후를 측정했다. (정상 4-7 mg/dL)이었다. 다음은?';
const fixed={...draft,choices:[],stem:joined,answers:[1],reason:'띄어쓰기 교정'};
test('Korean spacing gets an actual full draft and separate language review without clinical evidence',async()=>{
  for(const message of [spacingTask.message,'[원문 대조] 띄어쓰기가 잘못됐어요.','문장에 공백 오류']){
    let checked=0;
    const run=async(prompt,schema,search)=>{
      assert.equal(search,false);
      if(!schema.properties.agree){assert.match(prompt,/띄어쓰기 교정/);return fixed;}
      checked++;
      assert.doesNotMatch(prompt,/"report":/);
      const data=input(prompt);
      assert.equal(data.proposed.stem,joined);assert.equal(data.proposed.explanation,spaced.originalAnswerText);
      assert.deepEqual(data.proposed.answers,[1]);assert.deepEqual(data.proposed.choices,spaced.choices);
      return {agree:true,medical:false,answers:[1],evidence:[]};
    };
    const {patch}=await decideWith(run,()=>assert.fail())({...spacingTask,message},yes);
    assert.equal(checked,1);assert.equal(patch.stem,joined);assert.equal(patch.answerMode,'keep');
    assert.equal(patch.choices,undefined);assert.deepEqual(patch.references,[]);
  }
});
test('spacing cannot smuggle in new digits, units, line breaks, choices, grading, or a rejected edit',async()=>{
  for(const change of [{stem:joined.replace('4시간','5시간')},{stem:joined.replace('4-7 mg','4-7mg')},
    {stem:joined.replace('투여','투\n여')},{stem:joined.replace('후','전')},{medical:true},
    {answers:[2]},{ungraded:true,answers:[]},{choices:['B','A']},{after:'새 해설',before:spaced.originalAnswerText},
    {stem:spaced.stem},{stem:''}]){
    const result=await decideWith(model({...fixed,...change}),async()=>links)(spacingTask,yes);
    assert.ok(!result.patch,JSON.stringify(change));
  }
  for(const vote of [{medical:true},{agree:false},{answers:[2]}]){
    const run=async(_,s)=>s.properties.agree?{agree:true,medical:false,answers:[1],...vote}:fixed;
    assert.ok(!(await decideWith(run,async()=>links)(spacingTask,yes)).patch);
  }
  assert.equal(await decideWith(model(fixed))(spacingTask,async()=>false),null);
});
test('spacing may repair a choice or explanation without replacing the published question or its key',async()=>{
  const old={stem:'현재 질문?',answerMode:'replace',choices:['활 력징후','다른 보기'],answers:[2],
    explanation:'설 명 유지',references:[links[0]],reason:'이전 수정',enabled:true};
  for(const d of [{choices:['활력징후','다른 보기']},{before:'설 명',after:'설명'}]){
    const {patch}=await decideWith(model({...fixed,stem:'',answers:[2],...d}),()=>assert.fail())({...spacingTask,old},yes);
    assert.equal(patch.stem,old.stem);assert.deepEqual(patch.choices,d.choices||old.choices);
    assert.equal(patch.explanation,d.after?'설명 유지':old.explanation);
    assert.deepEqual(patch.answers,[2]);assert.deepEqual(patch.references,old.references);
  }
});

test('form-generated answer boilerplate must not override a specific spacing request',async()=>{
  const header='[원문 검토] 원문 자체의 정답이나 해설을 검토해 주세요.';
  for(const prefix of [header+' ',header+'\n','[원문 대조] 앱에 옮긴 내용이 원문과 달라요. ','[원문 대조] 원문과 비교해서 잘못 옮긴 부분을 수정해 주세요.\n']){
    const detail='띄어쓰기가 이상해요';
    const result=await decideWith(async(prompt,schema,search)=>{
      if(!schema.properties.agree){
        assert.equal(input(prompt).report,detail);
        assert.match(prompt,/한글 띄어쓰기 교정/);
        assert.doesNotMatch(prompt,/원문 자체의 정답이나 해설|정답과 해설, 문항의 모호성/);
      }
      assert.equal(search,false);
      return model(fixed)(prompt,schema);
    })({...spacingTask,category:prefix.includes('검토')?'해설':'문제·선지',message:prefix+detail},yes);
    assert.equal(result.patch.stem,joined);
  }
  for(const detail of ['',' 띄어쓰기와 정답 모두 검토']){
    const result=await decideWith(async prompt=>{
      assert.match(prompt,/원문 자체의 검토 요청/);
      return {decision:'unclear',reason:'근거 부족'};
    })({...spacingTask,category:'해설',message:header+detail},()=>assert.fail());
    assert.equal(result.patch,undefined);
  }
});
