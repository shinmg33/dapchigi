'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../content-core.js'),F=require('../filters.js');
const {historical}=require('./bank-cohort.cjs');
const s=fs.readFileSync(require.resolve('../data.js'),'utf8');
const bank=JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));
function original(id){
  const [sid,no]=id.split('~');
  const q=bank.subjects.find(x=>x.id===sid).items.find(x=>String(x.no)===no);
  return {...q,sid};
}
const load=id=>C.sourceQuestion(original(id));


C.restoreExams(bank.subjects);
const pm=bank.subjects.find(s=>s.id==='pm').items.map(q=>C.sourceQuestion({...q,sid:'pm'})).filter(historical);
const exams=pm.filter(q=>q.source.includes('직업환경의학'));
const byNo=n=>pm.find(q=>q.no===String(n));
const groups=C.occupationalIndex(pm);
test('Occupational medicine repetitions keep exam IDs and separate conflicting keys',()=>{
  assert.equal(exams.length,132);
  assert.equal(new Set(groups.values()).size,25);
  assert.equal(groups.size,69);
  assert.equal(C.collapseOccupational(exams,groups,()=>false).length,88);
  assert.deepEqual(groups.get(byNo(607)).map(q=>q.no).sort(),['251','607']);
  assert.equal(groups.has(byNo(632)),false);
  assert.equal(groups.has(byNo(564)),false);
  assert.equal(groups.get(byNo(266)).length,3);
  const visible=groups.get(byNo(285));
  assert.equal(C.collapseOccupational(visible,groups,()=>false)[0],byNo(285));
  assert.equal(C.collapseOccupational(visible,groups,q=>q.no==='600')[0],byNo(600));
  assert.equal(C.collapseOccupational(visible,groups,()=>false,null,byNo(625))[0],byNo(625));
  const exact=visible.filter(q=>F.matchesYear(q,'2023','exact'));
  assert.deepEqual(C.collapseOccupational(exact,groups,()=>false),[byNo(625)]);
});
test('Changed text, numbers, keys, or a new figure break a group. Choice reordering alone does not',()=>{
  const a=byNo(285),b=byNo(600);
  const swap={...b,choices:b.choices.slice().reverse(),answer:[2]};
  assert.equal(C.occupationalIndex([a,swap]).size,2);
  for(const changed of [{...swap,answer:[4]},{...b,stem:b.stem+'1'},
    {...b,choices:[b.choices[0]+'의',...b.choices.slice(1)]},
    {...b,adminCorrection:{figure:[2,0,0,5000,5000]}},{...b,manualReview:true}]){
    assert.equal(C.occupationalIndex([a,changed]).size,0);
  }
});

test('Year-specific sources keep their figures and never share a wrong-key variant',()=>{
  for(let n=617;n<=641;n++){
    const q=byNo(n);
    assert.equal(q.sourceDocument,'pm/15.pdf',String(n));
    const p=q.sourcePages.at(-1),a=q.sourceAnswerPages[0];
    assert.ok(p.page<a.page||p.page===a.page&&p.rect[3]<=a.rect[1],String(n));
  }
  assert.deepEqual(byNo(632).answer,[3]);
  assert.equal(byNo(285).answerFigures[0].page,131);
  assert.equal(byNo(625).sourceAnswerPages[0].page,38);
  for(const n of [286,287,288,289,290,291,293,294,295,296])assert.doesNotMatch(C.explanationOf(byNo(n)),/지속적인 소음노출이/);
  assert.match(C.explanationOf(byNo(267)),/지속적인 소음노출이/);
  assert.deepEqual(byNo(539).answer,[]);
  assert.match(C.explanationOf(byNo(824)),/100\/1,000=10%/);
});
test('Anesthesia versions with different last options stay distinct by grade',()=>{
  C.restoreExams(bank.subjects);
  const a=load('an~pdf-0103'),b=load('an~pdf-0103-2');
  assert.equal(a.choices.length,5);assert.equal(b.choices.length,5);
  assert.equal(a.choices.at(-1),'갑상선 기능 항진증');
  assert.equal(b.choices.at(-1),'만성 알코올 투여');
  assert.ok(F.matchesYear(a,'2022','exact','4')&&!F.matchesYear(a,'2022','exact','2'));
  assert.ok(F.matchesYear(b,'2022','exact','2')&&!F.matchesYear(b,'2022','exact','4'));
  assert.deepEqual(a.answer,b.answer);
  assert.equal(a.answerFigures[0].page,47);
  assert.deepEqual(load('pedi~1186').images,[]);
  assert.ok(load('pedi~1186').answerFigures.length);
  assert.equal(load('cs~106').sourcePages.length,1);
  assert.equal(load('derm~50').sourcePages.at(-1).rect[3],337);
});
