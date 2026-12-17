const {test}=require('node:test');
const assert=require('node:assert/strict');
const groups=require('../subject-groups.js');
const filters=require('../filters.js');
const plans=require('../content/exam-variants.json');
global.window={};
require('../data.js');
const all=groups.unique(groups.group(window.DAPCHIGI.subjects));
const bank=new Map(all.map(q=>[q.sid+':'+q.no,q]));
const get=(sid,no)=>bank.get(sid+':'+no);
const within=(r,t)=>r.page===t.page &&
  Math.min(r.rect[2],t.rect[2])>Math.max(r.rect[0],t.rect[0]) &&
  Math.min(r.rect[3],t.rect[3])>Math.max(r.rect[1],t.rect[1]);

test('2025 여성생식의학 03번 has one independent record per actual option set',()=>{
 const a=get('ob','83-1'),b=get('ob','83');
 assert.deepEqual([a.displayNo,b.displayNo],['83-1','83-2']);
 assert.equal(a.stem,b.stem);
 assert.doesNotMatch(a.stem,/LMWH|Clopidogrel|Aspirin/);
 assert.deepEqual(a.choices,['Warfarin 유지','Aspirin 단독','저분자량 헤파린(LMWH)','ACE 억제제','Clopidogrel']);
 assert.match(b.choices[1],/LMWH/);
 assert.match(a.originalAnswerText,/③ LMWH/);
 assert.match(b.originalAnswerText,/② LMWH/);
 assert.doesNotMatch(b.originalAnswerText,/ACE 억제제/);
 assert.equal(b.gradingVersion,undefined);
 assert.deepEqual(a.sourcePages[0],b.sourcePages[0]);
 assert(!within(a.sourcePages[1],b.sourcePages[1]));
 for(const [q,own,other] of [[a,'4','2'],[b,'2','4']]){
  assert.equal(q.choices.length,5);
  assert.deepEqual(q.answer,[1]);
  assert(filters.matchesYear(q,2025,'exact',own));
  assert(!filters.matchesYear(q,2025,'exact',other));
  assert.deepEqual(q.examTags,[{year:2025,grade:own,number:'03'}]);
 }
 const history={ob:{83:{ok:true,picked:[1]}}};
 assert.equal(groups.completion({items:[a,b]},history).solved,1);
 assert.equal(groups.completion({items:[a]},history).solved,0);
});

test('distinct year keys, neighboring solutions, columns and multi-select survive splitting',()=>{
 assert.deepEqual([get('og','258').answer,get('og','258-2').answer],[[1],[5]]);
 assert.deepEqual(get('ob','365-2').answer,[1,3]);
 const a=get('derm','249'),b=get('derm','249-2');
 assert.deepEqual([a.answer,b.answer],[[4],[3]]);
 assert.doesNotMatch(a.originalAnswerText,/KOH/);
 assert.match(b.originalAnswerText,/KOH/);
 assert.equal(a.sourceGroup,undefined);
 const left=get('lm4','pdf-0038-1'),right=get('lm4','pdf-0038');
 assert.deepEqual([left.answer,right.answer],[[2],[3]]);
 assert(!within(left.questionFigureRegions[0],right.questionFigureRegions[0]));
 assert.equal(get('rm','17').sourceGroup.length,8);
 assert.equal(get('rm','17-8').manualReview,true);
 assert.equal(get('ps','352-1').manualReview,true);
 assert.equal(get('rm','17').choices[2],'Poor');
 assert.deepEqual(get('rm','17').answer,[3]);
});

test('all variant groups keep one existing id, valid answer and bounded source regions',()=>{
 assert.equal(bank.size,all.length);
 assert.equal(plans.reduce((n,g)=>n+g.variants.length-1,0),162);
 for(const {sid,parent,variants} of plans){
  const members=variants.map(v=>get(sid,v.no));
  assert.equal(members.filter(q=>q.no===parent).length,1);
  assert.equal(new Set(members.map(groups.number)).size,members.length);
  for(const [i,q] of members.entries()){
   assert(q.stem.trim() && q.originalAnswerText.trim() && q.examTags.length);
   assert.equal(q.manualReview,!q.answer.length);
   assert(q.answer.every(n=>q.choices[n-1]));
   assert(![q.stem,...q.choices].some(s=>/정답\s*[:：]|해설\s*[:：]|[①-⑤].+[①-⑤]/.test(s)),sid+q.no);
   if(members.length>1)assert.equal(q.examVariant.index,i+1);
   if(q.sourceGroup)assert.deepEqual(q.sourceGroup.map(p=>p.no),variants.map(p=>p.no));
   for(const r of [...q.sourcePages,...q.questionFigureRegions||[],...q.sourceAnswerPages||[]]){
    const [x,y,u,v]=r.rect;
    assert(x>=0&&x<u&&u<=r.size[0]&&y>=0&&y<v&&v<=r.size[1]);
    assert.equal(window.DAPCHIGI.sourceDocuments[q.sourceDocument].pages[r.page-1],r.src);
   }
   for(const r of q.sourcePages) for(const a of q.sourceAnswerPages||[]) assert(!within(r,a),sid+q.no);
  }
 }
});
