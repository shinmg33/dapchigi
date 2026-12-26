const {test}=require('node:test');
const assert=require('node:assert/strict');
global.window={};
require('../data.js');
const groups=require('../subject-groups.js');
const filters=require('../filters.js');
const {historical}=require('./bank-cohort.cjs');
const views=groups.group(window.DAPCHIGI.subjects);
const all=groups.unique(views);
const view=id=>views.find(s=>s.id===id);
const bank=new Map(all.map(q=>[q.sid+':'+q.no,q]));

test('all original and newly linked exam occurrences match their own year and grade',()=>{
  assert.equal(bank.size,all.length);
  let repeated=0;
  for(const [id,q] of bank){
    const years=new Set(filters.yearsOf(q));
    if(years.size>1) repeated++;
    for(const tag of filters.papers(q)){
      assert.ok(filters.matchesYear(q,tag.year,'exact',tag.grade),id);
      assert.ok(filters.matchesYear(q,tag.year,'since',tag.grade),id);
    }
    for(const year of q.years||[])assert.ok(years.has(year),id);
  }
  assert.ok(repeated>=2098);
  const q=bank.get('pedi:138');
  for(const [year,grade,expected] of [[2022,'2',true],[2023,'4',true],[2022,'4',false],[2023,'2',false]])
    assert.equal(filters.matchesYear(q,year,'exact',grade,'2'),expected);
});

test('course term, record identity and original paper grade stay independent',()=>{
  assert.equal(view('neuro').term,'3학년 1학기');
  assert.equal(view('ns').term,'3학년 2학기');
  const shared=all.filter(q=>q.alsoIn);
  assert.equal(shared.length,25);
  for(const q of shared){
    assert.ok(view(q.alsoIn).items.includes(q));
    assert.equal(groups.find(views,q.alsoIn,groups.cursor(q,q.alsoIn)),q);
  }
  assert.equal(all.filter(historical).length,9497);
  assert.equal(view('neuro').items.filter(historical).length,55);
  assert.equal(view('ns').items.filter(historical).length,524);
  const history={ns:{26:{ok:true}}};
  for(const sid of ['neuro','ns'])assert.equal(groups.completion(view(sid),history).solved,1);
  assert.equal(groups.completion({items:all},history).solved,1);
});

test('unidentified numbers follow the numbered questions of the same year',()=>{
  const items=filters.placeUnnumbered(view('ps').items.filter(q=>q.year===2026));
  const first=items.findIndex(q=>q.unnumbered);
  assert.ok(first>0);
  assert.ok(items.slice(first).every(q=>q.unnumbered));
  for(const no of ['173','192','276']) assert.ok(items.slice(first).includes(bank.get('ps:'+no)));
});

test('new papers link to existing records or add distinct questions only once',()=>{
  const {papers}=require('../content/neuro-supplement.json');
  const entries=Object.values(papers).flatMap(p=>Object.values(p.entries));
  const counts={};
  for(const entry of entries){
    counts[entry.kind]=(counts[entry.kind]||0)+1;
    if(entry.kind!=='missing')assert.ok(bank.has(entry.id),entry.id);
  }
  assert.deepEqual(counts,{new:51,linked:45,missing:2});
  assert.equal(new Set(entries.filter(e=>e.kind==='new').map(e=>e.id)).size,51);
});
