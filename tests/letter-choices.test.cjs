'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../reviewed-bank.js'),C=require('../content-core.js');
const {risks}=require('../tools/audit-rendered.cjs');
const {load}=require('../tools/review-worker/start.cjs');
const {historical}=require('./bank-cohort.cjs');

test('Korean answer keys and direct choices need explicit, unambiguous evidence',()=>{
  const base={sid:'example',no:1,stem:'해당하는 것은?\n가. 첫째\n나. 둘째\n다. 셋째\n라. 넷째',choices:[],answer:[],originalAnswerText:'풀이\n정답 가, 다'};
  assert.deepEqual(R.detectLetterChoices(base),{stem:'해당하는 것은?',choices:['첫째','둘째','셋째','넷째'],choiceLabels:'가나다라',answer:[1,3]});
  assert.ok(risks(base).includes('unparsed-letter-choices'));
  assert.deepEqual(R.letterKey('답: ㄷ, ㄱ','ㄱㄴㄷㄹ'),[1,3]);
  assert.deepEqual(R.letterKey('가·다','가나다라'),[1,3]);
  for(const value of ['가, 가','가, 마','가?','가, 다 또는 나','2','답 없음'])assert.equal(R.letterKey(value,'가나다라'),null);
  for(const patch of [{answerText:'나, 라'},{originalAnswerText:'정답 가, 다?'},{choices:['가, 나','가, 다']},
    {stem:base.stem+'\n① 가, 나 ② 가, 다'},{stem:base.stem.replace('나.','라.')},{answerFragment:true},{oxAnswers:['O','X']}])
    assert.equal(R.detectLetterChoices({...base,...patch}),null);
  assert.equal(R.names({},[1,3]),'1, 3번');
  assert.equal(R.label({choiceLabels:'가나다라'},5),'마');
});
test('All reviewed letter keys are playable and placements have matching source text',()=>{
  const bank=load();
  let letters=0,multi=0,figures=0;
  for(const [id,q] of bank){
    if(q.choiceLabels){
      assert.equal(q.choiceLabels.length,q.choices.length,id);
      assert.deepEqual(C.effective(q,null).answer,q.answer,id);
      if(historical(id)){
        letters++;if(q.answer.length>1)multi++;
        assert.equal(R.names(q,q.answer),q.answerText,id);
        assert.equal(q.manualReview,false,id);
        assert.ok(!q.shortAnswer&&!q.flag&&!q.stemMissing&&q.answer.length,id);
      }else{
        assert.equal(q.manualReview,!q.answer.length,id);
        assert.ok(q.answer.every(n=>Number.isInteger(n)&&n>=1&&n<=q.choices.length),id);
        assert.equal(q.answerText||'',R.names(q,q.answer),id);
      }
    }
    const photos=q.answerFigures||[], inline=photos.filter(f=>f.diagramText);
    if(!inline.length)continue;
    const text=C.explanationOf(q),{remaining,layouts}=R.placeDiagrams(text,q.sourceTables?.explanation,photos);
    assert.equal(remaining.length,photos.length-inline.length,id);
    for(const t of layouts.filter(t=>t.diagram)){
      if(historical(id))figures++;
      assert.equal(Array.from(text).slice(t.start,t.end).join(''),t.region.diagramText,id);
    }
  }
  assert.deepEqual([letters,multi,figures],[26,23,17]);
  for(const id of ['ob~338','ob~461'])assert.deepEqual(bank.get(id).answer,[1,3]);
  const q=bank.get('ob~461');
  assert.ok(!q.sourceCombined&&q.sourcePages[0].rect[3]<=q.sourceAnswerPages[0].rect[1]);
  assert.equal(q.sourcePages[0].page,250);
  assert.doesNotMatch(C.explanationOf(q),/\|\s*\|/);
  assert.equal(R.names(bank.get('pm~775'),[1,3]),'ㄱ, ㄷ');
  assert.doesNotMatch(C.explanationOf(bank.get('path~24')),/Adenocarcinoma in situ/);
});
test('Admitted Korean choices can explicitly withhold grading while preserving label checks',()=>{
  const q={sid:'pm',no:'paper-1',stem:'Which items?',choices:['one','two','three'],
    choiceLabels:'가나다',answer:[1,3],answerText:'가, 다',intakeKind:'multiple'};
  const wrong=row=>risks(row).includes('invalid-letter-key');
  assert.equal(wrong(q),false);
  assert.equal(wrong({...q,answerText:'가, 나'}),true);
  assert.equal(wrong({...q,answerText:undefined}),true);
  const held={...q,intakeKind:'ungraded',manualReview:true,flag:true,answer:[],answerText:undefined};
  assert.equal(wrong(held),false);
  for(const change of [{intakeKind:'multiple'},{choiceLabels:'가다나'},{flag:false},{manualReview:false},
    {answerText:'다'},{answer:[3]}])assert.equal(wrong({...held,...change}),true);
});
test('Flow diagrams retain exact offsets and never overwrite unrelated tables or repeated text',()=>{
  const f={diagramText:'A → B'};
  assert.ok(R.diagramCandidate('A |  | B |  | C'));
  assert.ok(R.diagramCandidate('아래의 순서도를 참고'));
  assert.equal(R.placeDiagrams('📑 A → B',[],[f]).layouts[0].start,2);
  for(const s of ['다른 텍스트','A → B A → B'])assert.deepEqual(R.placeDiagrams(s,[],[f]).remaining,[f]);
  assert.deepEqual(R.placeDiagrams('A → B',[{start:1,end:2}],[f]).remaining,[f]);
});
