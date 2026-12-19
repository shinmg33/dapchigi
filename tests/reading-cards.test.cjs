const {test}=require('node:test');
const assert=require('node:assert/strict');
const create=require('../reading-cards.js');
const questions=[1,2,3,4].map(no=>({sid:'pm',no}));
const first={sid:'pm',id:'first',anchor:'2',title:'위용종',years:[2018,'2019'],members:['2','3']};
const last={sid:'pm',id:'last',anchor:'4',title:'내용 정리',years:[2024],replaces:'4'};
const R=create([first,last]);
function order(visible,opts){
  return R.plan(visible,questions,opts).steps.map(step=>step.card?.id??visible[step.pos].no);
}
test('cards precede the first question of a unit and replace only explicit readings',()=>{
  assert.deepEqual(order(questions),[1,'first',2,3,'last']);
  assert.deepEqual(R.plan(questions,questions).questions,[0,2,3,4]);
  assert.equal(questions.length,4);
  assert.deepEqual(order(questions,{filter:'wrong'}),[1,2,3,4]);
  assert.ok(order(questions,{linked:questions[3]}).includes(4));
  assert.deepEqual(order(questions,{filter:'unsolved',state:id=>id==='first'?'review':null}),[1,2,3,'last']);
  assert.deepEqual(order(questions,{filter:'unsolved',state:id=>id==='first'?'read':null}),[1,2,3,'last']);
});
test('year opt-in changes only cards, even when the anchor is filtered out',()=>{
  const visible=[questions[0],questions[2],questions[3]];
  assert.deepEqual(order(visible,{year:'2021'}),[1,3,'last']);
  assert.deepEqual(order(visible,{year:'2021',allYears:true}),[1,'first',3,'last']);
  assert.equal(R.matchesYear(first,2019,'exact'),true);
  assert.equal(R.matchesYear(first,2017,'exact'),false);
  assert.equal(R.matchesYear(first,2017,'since'),true);
  assert.equal(R.matchesYear({years:[]},2021,'since'),false);
  assert.deepEqual(order([],{year:2026,allYears:true}),['first','last']);
  assert.deepEqual(order(visible,{year:2021,pinned:'first'}),[1,'first',3,'last']);
});
test('a second paper can place a concept in a later exam year',()=>{
  const reader=create([first],[{id:'pm',items:[{no:2,otherPapers:[{year:2024}]}]}]);
  assert.equal(reader.matchesYear(reader.get('first'),2024,'exact',false),true);
  assert.equal(reader.matchesYear(reader.get('first'),2023,'exact',false),false);
});
test('trimming is limited to the specified field, course and question',()=>{
  const reader=create([{...first,trim:{no:'2',field:'originalAnswerText',from:'다음 단원'}}]);
  const q={sid:'pm',no:2,originalAnswerText:'해설\n다음 단원',stem:'원문 다음 단원'};
  assert.equal(reader.trim(q,'originalAnswerText'),'해설');
  assert.equal(reader.trim(q,'stem'),q.stem);
  assert.equal(reader.trim({...q,sid:'ob'},'originalAnswerText'),q.originalAnswerText);
  assert.equal(q.originalAnswerText,'해설\n다음 단원');
});

test('each published crop exists, has a real question and uses its exam years',()=>{
  const fs=require('node:fs'),path=require('node:path');
  global.window={};
  require('../data.js');
  require('../reading-data.js');
  const cards=window.SCHReadingData,byId=new Map();
  for(const subject of window.DAPCHIGI.subjects)for(const q of subject.items)byId.set(subject.id+':'+q.no,q);
  assert.ok(cards.length>=70);
  assert.equal(new Set(cards.map(c=>c.id)).size,cards.length);
  const reader=create(cards);
  for(const c of cards){
    const lookup=n=>{const q=byId.get(c.sid+':'+n);assert.ok(q,c.id+' '+n);return q};
    lookup(c.anchor);
    if(c.replaces)lookup(c.replaces);
    const yrs=c.members.map(lookup).flatMap(q=>q.examTags?.length?q.examTags.map(e=>e.year):[q.year]).filter(Boolean).map(Number);
    assert.deepEqual(c.years,[...new Set(yrs)].sort(),c.id);
    for(const cut of [c.trim].flat().filter(Boolean)){
      const q={...lookup(cut.no),sid:c.sid};
      assert.ok(reader.trim(q,cut.field).length<q[cut.field].length,'No cut at '+c.id+' '+cut.no);
    }
    for(const r of c.regions){
      const [x,y,X,Y]=r.rect;
      assert.ok(x>=0&&x<X&&X<=r.size[0]&&y>=0&&y<Y&&Y<=r.size[1],c.id);
      assert.ok(r.src.startsWith('assets/sources/')&&fs.existsSync(path.resolve(__dirname,'..',r.src)),r.src);
    }
  }
  const diabetes=reader.get('src-ob-231');
  assert.equal(reader.matchesYear(diabetes,2021,'since',false),false);
  assert.equal(reader.matchesYear(diabetes,2021,'since',true),true);
});
