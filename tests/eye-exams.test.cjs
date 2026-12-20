'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const C=require('../content-core.js'),F=require('../filters.js'),G=require('../subject-groups.js');
const raw=fs.readFileSync(require.resolve('../data.js'),'utf8');
const {subjects,sourceDocuments}=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
const items=subjects.find(s=>s.id==='eye').items;
const original=structuredClone(items);
const byNo=(rows,no)=>rows.find(q=>q.no==='pdf-0'+no);
const get=no=>C.sourceQuestion({...byNo(items,no),sid:'eye'});
C.restoreExams(subjects);

test('Eye scans with a misprinted final option label keep five selectable choices',()=>{
  for(const [no,key,expected] of [[352,3,/증상 발생 최소/],[421,4,/시각로 부챗살/]]){
    const q=get(no);
    assert.equal(q.choices.length,5);
    assert.match(q.choices[4],expected);
    assert.deepEqual(q.answer,[key]);
    assert.doesNotMatch(q.searchText,/\n6\n/);
    assert.ok(q.originalQuestionText.includes('⑤ '+q.choices[4]));
    assert.ok(C.explanationOf(q).length);
  }
  assert.equal(get(421).images_a.length,1);
  assert.equal(get(440).choices.length,4);
});

test('Eye follow-up prompts have independent sources, solutions and searchable text',()=>{
  C.restoreExams(subjects);
  assert.equal(items.length,original.length+4);
  for(const [no,cue,first,second] of [
    [128,'19 세 남자가',[2],[4]],[294,'망막박리',[5],[2]],
    [348,'조절력이 저하되어도',[],[]],[440,'안구 파열',[2],[1]]
  ]){
    const q=get(no),r=get(no+'-2');
    assert.equal(items.indexOf(byNo(items,no+'-2')),items.indexOf(byNo(items,no))+1);
    assert.equal(G.number(r),no+'-2');
    assert.equal(C.validId(r.no),true);
    assert.deepEqual(q.answer,first);
    assert.deepEqual(r.answer,second);
    for(const value of [q.bodyHtml,q.originalAnswerText,q.searchText])assert.ok(!value.includes(cue));
    assert.ok(r.searchText.includes(cue)&&r.stem.includes(cue));
    assert.ok(!r.searchText.includes(q.stem));
    assert.equal(q.sourceImages.length+q.sourceAnswerImages.length,0);
    assert.equal(C.explanationOf(r),r.originalAnswerText);
    assert.equal(r.importBasis,undefined);
  }
  assert.equal(get('128-2').choices[3],'진단에 각막지형도가 도움이 된다.');
  assert.ok(F.matchesYear(get('128-2'),'2020','exact','2'));
  assert.ok(F.matchesYear(get('294-2'),'2018','exact','4'));
  assert.ok(F.matchesYear(get('348-2'),'2019','exact','3'));
  assert.deepEqual(F.yearsOf(get('440-2')),[]);
  assert.equal(F.matchesYear(get('440-2'),'2022','exact'),false);
  assert.equal(F.matchesYear(get('440-2'),''),true);
  assert.equal(Object.keys(get('294-2').choiceMedia).length,5);
  assert.deepEqual(get(294).choiceMedia,get('294-2').choiceMedia);
  assert.equal(get('348-2').choices.length,9);
  assert.ok(get(348).manualReview&&get('348-2').manualReview);
  assert.match(get(348).originalAnswerText,/답: 1 2 4 5 7 8 9$/);
  assert.match(get('348-2').originalAnswerText,/답: 1 6 7$/);
  assert.equal(get('440-2').sourceAnswerStartPage,182);
});

test('Eye scan crops stay inside the correct document and retain correction bases',async()=>{
  for(const no of [128,294,348,352,421,440]){
    assert.equal(await C.basis(byNo(original,no)),await C.basis(get(no)));
    const rows=[get(no)];
    if(byNo(items,no+'-2'))rows.push(get(no+'-2'));
    for(const q of rows){
      assert.equal(q.sourceDocument,'eye.pdf');
      assert.equal(q.sourcePages[0].page,q.pdfPage);
      assert.equal(q.sourceAnswerStartPage,q.sourceAnswerPages[0].page);
      for(const p of [...q.sourcePages,...q.sourceAnswerPages]){
        const [l,t,r,b]=p.rect;
        assert.equal(p.src,sourceDocuments['eye.pdf'].pages[p.page-1]);
        assert.ok(l>=0&&t>=0&&l<r&&t<b&&r<=p.size[0]&&b<=p.size[1]);
      }
      for(const p of q.sourcePages)for(const a of q.sourceAnswerPages){
        if(p.page===a.page)assert.ok(p.rect[3]<=a.rect[1]);
      }
    }
  }
  const changed={...byNo(original,440),stem:'different import'};
  const guard=[changed];
  C.restoreExams([{id:'eye',items:guard}]);
  assert.deepEqual(guard,[changed]);
});
