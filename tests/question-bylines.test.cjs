'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs');
const C=require('../content-core.js');
const {historical,assertActiveIds}=require('./bank-cohort.cjs');
const text=fs.readFileSync(require.resolve('../data.js'),'utf8');
const bank=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
const questions=require('../tools/review-worker/start.cjs').load();
const raw=(sid,no)=>({...bank.subjects.find(s=>s.id===sid).items.find(q=>q.no===no),sid});

test('Reader, editor and proposals omit the surgery byline but keep grading and source coordinates',async()=>{
  const q=questions.get('su~416'), source=raw('su','416');
  const removed=source.stem.slice(q.stem.length);
  assert.match(removed,/^ \([가-힣]{3}\)$/);
  assert.match(q.stem,/무엇인가\?$/);
  assert.ok(!q.originalQuestionText.includes(removed));
  assert.equal(await C.basis(q),await C.basis(source));
  assert.deepEqual(q.sourcePages,source.sourcePages);
  assert.deepEqual(q.choices,source.choices);
  assert.deepEqual(q.answer,[4]);
  assert.deepEqual(C.sourceQuestion(q),q);
  const old={stem:source.stem,answerMode:'keep',enabled:true,editorName:'viewer'};
  const active=C.effective(q,old);
  assert.equal(active.stem,q.stem);
  assert.equal(active.adminCorrection.stem,q.stem);
  assert.equal(active.adminCorrection.editorName,'viewer');
  assert.equal(active.gradingVersion,q.gradingVersion);
  assert.equal(old.stem,source.stem);
  const changed={...old,stem:'변경 '+old.stem};
  assert.equal(C.effective(q,changed).stem,'변경 '+q.stem);
  assert.equal(C.effective(q,changed).gradingVersion,C.effective(source,changed).gradingVersion);
});

test('Signatures do not drop material following a question or remove genuine medical labels',()=>{
  assert.match(questions.get('su~26').stem,/\? \/ WBC 19,500/);
  assert.match(questions.get('su~530').stem,/\?\n1\. Tumor size:/);
  assert.match(questions.get('an~pdf-0338').stem,/\?\nFVC : 정상, FEV1 : 감소/);
  assert.match(questions.get('pm~915').stem,/하였습니다\. \/ A 지역과 B 지역/);
  for(const id of ['su~751','su~780'])assert.doesNotMatch(questions.get(id).stem,/\/\s*$/);
  const lm=questions.get('lm4~pdf-0106');
  assert.match(lm.stem,/^안전한 수혈/);
  assert.match(lm.source,/15-15$/);
  assert.match(questions.get('lm3~pdf-0062').source,/\(수혈 증례\)$/);
  const keep='(대조군) (장미진) (요실금) (미복원) (오른쪽) (그림 9) (단위: 명) (사진 : sigmoid volvulus)';
  assert.equal(C.questionText({sid:'su'},keep),keep);
  assert.equal(C.questionText({sid:'pm'},'발문? (해 설자: / 홍길동)\n표 내용'),'발문?\n표 내용');
  assert.equal(C.questionText({sid:'pm'},'발문? (해설자: 홍길\n동)\n표 내용'),'발문?\n표 내용');
});

test('Audit all displayed stems, source titles and searchable question copies for bylines',()=>{
  let gaps=0;
  for(const [key,q] of questions){
    for(const field of ['stem','source','originalQuestionText','header','headerHtml']){
      const s=q[field]||'';
      assert.doesNotMatch(s,/\(\s*(?:해\s*설\s*자\s*:|출제교수|작성자\s*:?\s*\d{2}\s|검토자?\s*:)/,key);
      if(historical(key)&&['su','an'].includes(q.sid)&&['stem','originalQuestionText'].includes(field)){
        for(const token of s.matchAll(/\(([가-힣]{3})\)/g))
          assert.ok(['원위부','동영상','게실염','미복원','미수록'].includes(token[1]),key+' unreviewed annotation');
      }
    }
    if(q.stemGaps&&historical(key))gaps++;
    if(q.stemGaps||q.sid==='su'||q.sid==='an'){
      assert.equal(C.questionText(q,q.searchText),q.searchText,key);
      assert.equal(C.questionText(q,q.stem),q.stem,key);
    }
  }
  assert.equal(gaps,15);
  assertActiveIds(questions.keys());
});
