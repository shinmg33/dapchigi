'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const C=require('../content-core.js'),G=require('../subject-groups.js'),F=require('../filters.js');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const raw=read('data.js');
const {subjects}=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
const held=require('../tools/em-2026/awaiting-figures.json');
const expected='③⑤②②③③②③④②①④④②③②③①④⑤④⑤④③③③③④④④④③①⑤②⑤②④⑤①①②④④③①④⑤④③②③④③⑤②②⑤④③④③③②⑤③②②①④';
const permitted=new RegExp(read('firestore.rules').match(/\^em~[^$]+\$/)[0]);
const em=subjects.find(s=>s.id==='em');
const originals=em.items.map(q=>q.no);
const views=G.group(subjects);
C.restoreExams(subjects);
C.restoreExams(subjects);
const worker=require('../tools/review-worker/start.cjs').load();
const questions=em.items.filter(q=>q.sourceDocument==='em/2026-2.pdf');

test('Emergency block: preserve legacy progress, one stable ID per paper and no incomplete picture choices',()=>{
  assert.deepEqual(em.items.slice(0,originals.length).map(q=>q.no),originals);
  assert.equal(originals.length,607);
  assert.equal(new Set(em.items.map(q=>q.no)).size,em.items.length);
  assert.equal(questions.length,55);
  assert.equal(expected.length,70);
  assert.equal(questions.length+held.length,70);
  assert.equal(new Set(held.map(q=>q.number)).size,held.length);
  const normalize=s=>s.normalize('NFC').replace(/\s+/g,'');
  const seen=new Set(em.items.slice(0,originals.length).filter(q=>q.year===2026&&/2학년/.test(q.source)).map(q=>normalize(q.stem+'|'+q.choices.join('|'))));
  for(let i=1;i<=70;i++){
    const no=String(i+590),key='em~'+no;
    const pending=held.find(q=>q.number===i);
    const q=G.find(views,'em',no);
    assert.equal(!!q,!pending,key);
    assert.equal(permitted.test(key),!pending,key);
    assert.equal(worker.has(key),!pending,key);
    const answer=expected.codePointAt(i-1)-0x245f;
    if(pending){
      assert.equal(pending.key,answer);
      assert.equal(pending.choices.length,i===26?0:5);
      assert.ok(pending.needsFigure&&pending.stem&&pending.explanation.startsWith('답: '+expected[i-1]));
      if(i===69)assert.equal(pending.manualReview,true);
      continue;
    }
    const current=C.sourceQuestion(q);
    assert.equal(current.source,'2026 2학년 응급의학과 외상학 블록시험 / '+i+'번');
    assert.ok(F.matchesYear(current,'2026','exact','2'));
    assert.ok(!F.matchesYear(current,'2025','exact'));
    assert.ok(!F.matchesYear(current,'2026','exact','3'));
    assert.equal(current.choices.length,5);
    assert.equal(new Set(current.choices).size,5);
    const fingerprint=normalize(current.stem+'|'+current.choices.join('|'));
    assert.ok(!seen.has(fingerprint),key+' duplicate');
    seen.add(fingerprint);
    assert.doesNotMatch(current.stem,/답:|풀이|①/);
    for(const c of current.choices){
      assert.ok(c.trim());
      assert.doesNotMatch(c,/답:|풀이|ref\)|^[①-⑤]/i);
    }
    assert.deepEqual(C.effective(current).answer,[answer]);
    assert.ok(!current.manualReview&&!current.flag);
    assert.ok(current.pdfPage>=1&&current.pdfPage<=current.sourceAnswerStartPage&&
      current.sourceAnswerStartPage<=current.sourceAnswerEndPage&&current.sourceAnswerEndPage<=55);
    const explanation=C.explanationOf(current);
    assert.ok(explanation.startsWith('답: '+expected[i-1]));
    assert.equal(explanation.match(/^답:/gm).length,1);
    assert.match(explanation,/\n풀이[\s\S]+\nref\)/);
    assert.doesNotMatch(explanation,/prof\.|AI 생성답변/i);
    const w=worker.get(key);
    assert.deepEqual(w.choices,current.choices);
    assert.equal(w.stem,current.stem);
    assert.deepEqual(w.answer,[answer]);
    assert.equal(C.explanationOf(w),explanation);
  }
  for(const bad of ['em~591-1','em~661','em~659','em~0610','em~9999'])assert.equal(permitted.test(bad),false);
});

test('Cross-page choices and final explanation retain their own boundaries',()=>{
  assert.equal(worker.get('em~592').sourceAnswerStartPage,2);
  assert.match(worker.get('em~606').choices.at(-1),/독성증후군/);
  assert.match(C.explanationOf(worker.get('em~615')),/가슴압박/);
  assert.doesNotMatch(C.explanationOf(worker.get('em~615')),/초음파 탐촉자/);
  assert.match(held.at(-1).explanation,/오답 풀이[\s\S]*강의록$/);
  assert.equal(held.at(-1).lastPage,55);
});
