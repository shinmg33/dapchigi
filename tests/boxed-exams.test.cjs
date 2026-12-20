'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../content-core.js'),F=require('../filters.js');
const raw=fs.readFileSync(require.resolve('../data.js'),'utf8');
const data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
const initial=new Map(data.subjects.flatMap(s=>s.items.map(q=>[s.id+'~'+q.no,{...q,sid:s.id}])));
C.restoreExams(data.subjects);
C.restoreExams(data.subjects);
const bank=data.subjects.flatMap(s=>s.items.map(q=>C.sourceQuestion({...q,sid:s.id})));
const get=id=>bank.find(q=>q.sid+'~'+q.no===id);
test('Study boxes have separate question and solution images and retain original cloud keys',async()=>{
  for(const id of ['path~26','path~66','derm~12','derm~13','derm~119','derm~148','derm~149','derm~154',
    'derm~200','derm~231','derm~272','ns~428']){
    const q=get(id),old=initial.get(id);
    assert.equal(await C.basis(q),await C.basis(old),id);
    assert.equal(q.sourcePages[0].page,q.pdfPage,id);
    assert.equal(q.sourceAnswerPages[0].page,q.sourceAnswerStartPage,id);
    assert.doesNotMatch(C.explanationOf(q),/추출된 원문에는 추가/,id);
    const p=q.sourcePages.at(-1),a=q.sourceAnswerPages[0];
    assert.ok(p.page<a.page||p.page===a.page&&p.rect[3]<=a.rect[1],id);
    for(const region of [...q.sourcePages,...q.sourceAnswerPages,...q.questionFigureRegions,...q.answerFigures]){
      assert.equal(region.src,data.sourceDocuments[q.sourceDocument].pages[region.page-1]);
    }
  }
  assert.equal(get('path~26').images.length,0);
  assert.equal(get('path~26').answerFigures[0].page,21);
  assert.match(C.explanationOf(get('path~66')),/Fibrinoid/);
  assert.doesNotMatch(C.explanationOf(get('path~66')),/carcinoma/);
  assert.match(C.explanationOf(get('derm~12')),/지연형/);
  assert.doesNotMatch(get('ns~428').originalQuestionText,/편두통/);
  assert.deepEqual(get('derm~148').sourceAnswerPages.map(p=>p.page),[74,75]);
  assert.equal(get('derm~149').questionFigureRegions[0].page,75);
  assert.equal(get('derm~149').answerFigures[0].page,76);
});
test('Each shared-choice prompt is scored with its own key and original year',()=>{
  for(const [no,answer,n] of [['13',[7],9],['13-1',[1,6,7,9],9],['13-2',[1,6,7],8],
    ['119',[2,4,7],9],['119-1',[2],9],['119-2',[4],5],['231',[1],5],['231-1',[],0]]){
    const rows=bank.filter(q=>q.sid==='derm'&&q.no===no);
    assert.equal(rows.length,1,no);
    const q=rows[0];
    assert.deepEqual(q.answer,answer,no);assert.equal(q.choices.length,n,no);
    assert.ok(q.choices.every(Boolean));
    assert.doesNotMatch(q.stem,/답은 돌발피진/);
  }
  assert.match(C.explanationOf(get('derm~119')),/②, ④, ⑦/);
  assert.ok(F.matchesYear(get('derm~231'),'2021','exact','3'));
  assert.ok(!F.matchesYear(get('derm~231'),'2019','exact'));
  assert.ok(F.matchesYear(get('derm~231-1'),'2019','exact','3'));
  assert.ok(F.matchesYear(get('derm~13-2'),'2012','exact','3'));
});
