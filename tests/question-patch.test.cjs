'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../content-core.js');

const statements=[
  '산과결합선에 수직인 것 중 가장 긴 길이이다.',
  'promontory에서 symphysis pubis상단까지 거리다.',
  '정상치는 10cm이다.',
  '이 수치는 아이의 머리가 반드시 통과해야하는 pelvic inlet 중 가장 짧은 전후 거리로, 산과력에 있어 가장 중요한 수치이다.',
  '이 수치가 정상 이상이라면 아이가 나오는 pelvic inlet이 정상으로 낳는데 문제가 없음을 의미한다.',
];
const unrecovered={sid:'ob',no:162,stem:statements.join(' / '),choices:[],answer:[],
  originalAnswerText:'답: 5\n풀이: 문제가 복원이 안되고 선지랑 그림만 있네요.'};
const base={sid:'pm',no:42,stem:'문제?',choices:['A','B'],answer:[1],gradingVersion:'base'};
const draft={explanation:'해설',reason:'보기 누락',references:[],answerMode:'replace',answers:[3],choices:['A','B','C']};
const live=(q,patch,basis='abc')=>({...patch,sid:q.sid,no:String(q.no),basis,enabled:true,revision:1});

test('ob 162 is a missing prompt, not a five-choice question with a known key',async()=>{
  assert.equal(C.missingPrompt(unrecovered),true);
  const choices=C.splitStatements(unrecovered);
  assert.deepEqual(choices,statements);
  const basis=await C.basis(unrecovered);
  const patch=C.normalize({...draft,choices,stemMissing:true,answerMode:'ungraded',answers:[5]},0);
  const published=live(unrecovered,patch,basis);
  assert(C.valid(published,unrecovered,basis));
  const effective=C.effective(unrecovered,published);
  assert.equal(effective.stem,C.MISSING_STEM);
  assert.equal(effective.stemMissing,true);
  assert.deepEqual(effective.choices,statements);
  assert.deepEqual(effective.answer,[]);
  assert(effective.manualReview && effective.flag);
  assert.equal(await C.basis(unrecovered),basis);
  assert.deepEqual(unrecovered.choices,[]);
  assert.equal(unrecovered.stem,statements.join(' / '));
});
test('guard against false positives for real prompts and slashes in clinical text',()=>{
  for(const stem of ['해당 질환은? / A / B / C','다음 중 옳은 것을 고르시오. / A / B / C','사진에 보이는 장치를 고르세요. / A / B / C','약물 5 mg/kg/day']) {
    assert.equal(C.missingPrompt({...unrecovered,stem}),false);
    assert.deepEqual(C.splitStatements({stem}),[]);
  }
  assert.equal(C.missingPrompt({stem:'1일 / 2일 / 3일'}),false);
  assert.equal(C.missingPrompt({stem:'증례 / 연령 / 투약력',originalAnswerText:'5번 선지 미복원'}),false);
  assert.equal(C.missingPrompt({stem:'증례 / 연령 / 투약력',originalAnswerText:'검사상 문제가 없어 경과를 관찰합니다.'}),false);
  assert.equal(C.missingPrompt({stem:unrecovered.stem,bodyHtml:'<p>문제가 복원이&nbsp;안되고 선지랑 그림만 있네요.</p>'}),true);
  assert.equal(C.missingPrompt({stem:'① A ② B ③ C'}),true);
  assert.equal(C.missingPrompt({stem:'① A ② B ③ C',sharedCase:{text:'올바른 것은?'}}),false);
  assert.deepEqual(C.splitStatements({stem:'① A ② B ③ C'}),['A','B','C']);
  assert.deepEqual(C.splitStatements({stem:'1. A\n2. B\n3. C'}),['A','B','C']);
  assert.deepEqual(C.splitStatements({stem:'1.5 cm / 2.5 cm / 3.5 cm'}),['1.5 cm','2.5 cm','3.5 cm']);
});
test('validate a replacement against the edited list, not the base choice count',async()=>{
  const patch=C.normalize({...draft,stem:'  수정 발문?  ',choices:['A','B ',' C']},2);
  assert.deepEqual(patch.choices,['A','B','C']);
  assert.equal(patch.stem,'수정 발문?');
  assert.deepEqual(patch.answers,[3]);
  const hash=await C.basis(base);
  const d=live(base,patch,hash);
  assert(C.valid(d,base,hash));
  for(const invalid of [
    {stem:' '},{stem:'a'.repeat(8001)},{stemMissing:'false'},{choices:[null]},{choices:['A',' ']},
    {choices:Array(21).fill('A')},{choices:['A','B','c'.repeat(2001)]},{choices:{}},{choices:['A','B']},
    {choices:[]},{choices:['B','A'],answerMode:'keep',answers:[]},{stemMissing:true},
    {stem:C.MISSING_STEM},{stem:'추정한 발문?',stemMissing:true,answerMode:'ungraded'},
  ]) {
    assert.throws(()=>C.normalize({...draft,...invalid},2));
    assert(!C.valid({...d,...invalid},base,hash));
  }
  assert.deepEqual(C.normalize({...draft,choices:[],answerMode:'ungraded'},2).answers,[]);
});
test('item edits separate prior grading, withdrawal restores base without changing its data',()=>{
  const before=structuredClone(base);
  const reordered=live(base,{...draft,choices:['B','A'],answers:[1]});
  const effective=C.effective(base,reordered);
  assert.deepEqual(effective.choices,['B','A']);
  assert.notEqual(effective.gradingVersion,base.gradingVersion);
  assert.equal(effective.gradingVersion,C.effective(base,{...reordered,revision:5,explanation:'new'}).gradingVersion);
  assert.notEqual(effective.gradingVersion,C.effective(base,{...reordered,stem:'수정?'}).gradingVersion);
  assert.notEqual(effective.gradingVersion,C.effective(base,{...reordered,choices:['A1','B']}).gradingVersion);
  const liveQuestion={...base,...effective};
  Object.assign(liveQuestion,C.effective(base,{...reordered,enabled:false}));
  assert.equal(liveQuestion.adminCorrection,null);
  for (const field of ['stem','choices','answer','gradingVersion']) assert.deepEqual(liveQuestion[field],base[field]);
  liveQuestion.choices[0]='modified';
  assert.deepEqual(base,before);
  const ungraded=C.effective(base,live(base,{...draft,answerMode:'ungraded',answers:[]}));
  assert.equal(ungraded.manualReview,true);
  assert.deepEqual(ungraded.answer,[]);
  assert.notEqual(ungraded.gradingVersion,base.gradingVersion);
});

test('spacing fallback only repairs known broken terms, preserving all other current fields',()=>{
  const current={...base,stem:'활 력징후와 호흡 수 14회/분. 투 여 4시간 후 태아심박동은 양호하였 다.',originalAnswerText:'해설'};
  const old={...draft,enabled:true,explanation:'이전 해설',references:['https://example.org/']};
  const q={...current,...C.effective(current,old)};
  const p=C.spacingDraft(current,q);
  assert.equal(p.stem,'활력징후와 호흡수 14회/분. 투여 4시간 후 태아심박동은 양호하였다.');
  assert.equal(p.beforeStem,current.stem);assert.deepEqual(p.choices,old.choices);
  assert.deepEqual(p.answers,[3]);assert.equal(p.explanation,old.explanation);
  assert.deepEqual(p.references,old.references);
  assert.equal(C.spacingDraft(current,{...q,stem:p.stem}),null);
  assert.equal(C.spacingDraft(current,{...q,stemMissing:true}),null);
  assert.equal(C.spacingDraft(current,{...q,stem:'잘못 된 투 여, 10 mg, 호흡 수 증가'}),null);
});

test('a pure Korean spacing repair keeps bank attempts while units, wording and answer edits still invalidate',()=>{
  const item={...base,stem:'활 력징후는? (1 mg) 이었다.',choices:['조 산아','다른 보기']};
  const spaced={...draft,stem:'활력징후는? (1 mg)이었다.',choices:['조산아','다른 보기'],answers:[1]};
  const version=change=>C.effective(item,live(item,{...spaced,...change})).gradingVersion;
  assert.equal(version({}),item.gradingVersion);
  for(const change of [{answers:[2]},{stem:'활력징후는? (1mg)이었다.'},{stem:'활력징후는? (2 mg)이었다.'},{choices:['다른 보기','조산아']}]){
    assert.notEqual(version(change),item.gradingVersion);
  }
});
