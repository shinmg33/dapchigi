'use strict';
const {assertActiveIds}=require('./bank-cohort.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const G=require('../subject-groups.js'),C=require('../content-core.js'),F=require('../filters.js');
const read=name=>fs.readFileSync(require.resolve('../'+name),'utf8');
const raw=read('data.js'),{subjects,sourceDocuments}=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
require('../offline-data.js');
const offline=globalThis.DAPCHIGI_OFFLINE.subjects;
const views=G.group(subjects);
C.restoreExams(subjects);
C.restoreExams(subjects);
const worker=require('../tools/review-worker/start.cjs').load();

test('Original explanation and art are separate from the next exam, with the printed key on page 407',async()=>{
  const a=worker.get('pedi~769'),b=worker.get('pedi~770'),q=worker.get('pedi~782');
  assert.deepEqual(a.answer,[3]);
  assert.match(C.explanationOf(a),/18-25[\s\S]*LA[\s\S]*X-ray[\s\S]*RVH, RBBB[\s\S]*심혈관 질환/);
  assert.ok(a.images_a.length);
  assert.equal(a.sourceAnswerPages[0].page,401);
  assert.equal(a.sourceAnswerPages[0].rect[3],b.sourcePages[0].rect[1]);
  assert.equal(b.sourcePages[0].rect[3],b.sourceAnswerPages[0].rect[1]);
  assert.match(b.originalQuestionText,/^4학년 소아청소년과학 22-35/);
  assert.doesNotMatch(b.originalQuestionText,/RVH|RBBB|18-25/);
  assert.equal(q.source,'2023 3학년 / 6번');
  assert.equal(q.sourceAnswerPages[0].page,407);
  assert.deepEqual(C.effective(q).answer,[3]);
  assert.equal(q.choices[2],'경과 관찰');
  assert.match(C.explanationOf(q),/^답: ③ 경과관찰/);
  assert.ok(!q.answerResolution && !q.manualReview && q.gradingVersion);
  assert.doesNotMatch(q.header,/④|정답/);
  assert.equal(await C.basis(q),await C.basis(G.find(views,'pedi','782')));
  assert.doesNotMatch(read('app.js'),/AI 생성답변|item\.aiExplanation/);
  for(const [id,item] of worker){
    assert.ok(!item.aiExplanation,id);
    assert.doesNotMatch(C.explanationOf(item)||'',/AI\s*생성답변/,id);
  }
});

test('Every split is accessible, year-filtered and offline, with matching worker and reader entries',()=>{
  const seen=new Set(),rules=read('firestore.rules');
  const allowed=rules.split("function realQuestion(key) { return key.matches('^(")[1].split(")$')")[0].split('|');
  for(const view of views){
    assert.equal(view.items.length,offline[view.id].count,view.id);
    const files=new Set(offline[view.id].files);
    for(const rawQuestion of view.items){
      const imported=C.sourceQuestion(rawQuestion),q=require('../reviewed-bank.js').apply(imported);
      const id=C.key(q.sid,q.no),w=worker.get(id);
      assert.ok(w,id);
      assert.equal(q.pageReviewed,w.pageReviewed,id);
      if(!q.pageReviewed&&!q.reviewSplit)continue;
      assert.deepEqual(q.answer,w.answer,id);
      assert.deepEqual(q.choices,w.choices,id);
      assert.equal(q.stem,w.stem,id);
      // Legacy HTML goes through DOMParser in the browser and the text decoder in the worker.
      if(q.bodyHtml&&!C.explanationOf(q)){
        assert.equal(w.bodyHtml,q.bodyHtml,id);
        assert.ok(C.explanationOf(w),id);
      }else assert.equal(C.explanationOf(q),C.explanationOf(w),id);
      assert.deepEqual(C.sourceQuestion(imported),imported,id);
      assert.deepEqual(require('../reviewed-bank.js').apply(q),q,id);
      if(q.reviewSplit){
        assert.ok(!seen.has(id)&&allowed.includes(id),id);
        seen.add(id);
        assert.ok(worker.has(C.key(q.sid,q.splitFrom)),id);
        assert.equal(G.find(views,view.id,G.cursor(q,view.id)),rawQuestion,id);
        assert.ok(q.sourcePages?.length && q.stem && q.source && q.section,id);
        assert.ok(q.answer.length||q.manualReview,id);
        if(q.year)assert.ok(F.matchesYear(q,String(q.year),'exact'),id);
      }
      for(const p of [...q.sourcePages||[],...q.sourceAnswerPages||[],...q.questionFigureRegions||[],...q.answerFigures||[]]){
        assert.equal(p.src,sourceDocuments[q.sourceDocument].pages[p.page-1],id);
        assert.ok(files.has(p.src),id);
        if(!p.rect)continue;
        const [x,y,r,b]=p.rect,[width,height]=p.size;
        assert.ok(x>=0&&y>=0&&x<r&&y<b&&r<=width&&b<=height,id);
      }
      for(const f of [...q.images||[],...q.images_a||[],...q.sourceImages||[],...q.sourceAnswerImages||[],...Object.values(q.choiceMedia||{}).map(m=>m.src)]){
        assert.ok(files.has(f),id+' '+f);
      }
    }
  }
  assert.equal(seen.size,149);
  assert.deepEqual(allowed,[...seen].sort());
  assertActiveIds(worker.keys());
});
