'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const C=require('../content-core.js'),F=require('../filters.js');
const raw=fs.readFileSync(require.resolve('../data.js'),'utf8');
const {subjects,sourceDocuments}=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
const items=subjects.find(s=>s.id==='su').items;
const get=no=>items.find(q=>String(q.no)===String(no));
const old=structuredClone([615,617,644,646,843,844,897,899].map(get));
C.restoreExams(subjects);
test('Distinct surgery exams from the gap between two adjacent records',()=>{
  C.restoreExams(subjects);
  for(const [no,after,year,grade,answer] of [['616-1',616,2016,'4',1],['898-1',898,2025,'3',4]]){
    const q=get(no);
    assert.equal(items.filter(x=>x.no===no).length,1);
    assert.equal(items.indexOf(q),items.indexOf(get(after))+1);
    assert.deepEqual(q.answer,[answer]);
    assert.equal(q.choices.length,5);
    assert.ok(F.matchesYear(q,String(year),'exact',grade));
    assert.equal(q.sourcePages.at(-1).rect[3],q.sourceAnswerPages[0].rect[1]);
    for(const region of [...q.sourcePages,...q.sourceAnswerPages,...q.questionFigureRegions]){
      assert.equal(region.src,sourceDocuments[q.sourceDocument].pages[region.page-1]);
      const [x,y,right,bottom]=region.rect;
      assert.ok(0<=x&&x<right&&right<=region.size[0]&&0<=y&&y<bottom&&bottom<=region.size[1]);
    }
  }
  assert.match(get('616-1').choices[0],/10~12/);
  assert.match(get(617).choices[0],/10~20/);
  assert.equal(get('898-1').questionFigureRegions.length,2);
  assert.deepEqual(get('898-1').sourcePages.map(x=>x.page),[439,440]);
});
test('Keep existing surgery correction IDs while restoring adjacent explanation boundaries',async()=>{
  for(const q of old)assert.equal(await C.basis(q),await C.basis(get(q.no)));
  assert.deepEqual(get(644).answer,[]);
  assert.ok(get(644).manualReview);
  assert.match(get(644).images[0],/p0644_2/);
  assert.equal(get(897).questionFigureRegions[0].page,438);
  assert.deepEqual(get(899).sourcePages.map(x=>x.page),[440]);
  assert.deepEqual(get(899).sourceAnswerPages.map(x=>x.page),[440,441]);
  assert.equal(get(899).images_a.length,2);
  assert.match(C.explanationOf(get(899)),/moderate muscle weakness/);
  assert.doesNotMatch(get(899).originalQuestionText,/해설|재관류/);
  assert.match(get(899).choices[2],/미복원/);
});
