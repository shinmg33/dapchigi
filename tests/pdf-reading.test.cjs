'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const pdf=require('../pdf-reading.js');
const fs=require('node:fs'),path=require('node:path');
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../question-bank.js'),'utf8').slice('window.DAPCHIGI = '.length).replace(/;\s*$/,''));

test('Hide a matching answer only, including across differently ordered multiple keys',()=>{
  for(const line of ['답: 2번','정답：②','정 답: ②']) {
    const text=line+'\n해설:\n본문';
    assert.equal(text.slice(pdf.duplicateHeader(text,[2])),'본문');
    assert.equal(pdf.duplicateHeader(text,[1]),0);
    assert.equal(pdf.duplicateHeader(text,[]),0);
  }
  assert.equal(pdf.duplicateHeader('정답: ②, ①\n본문',[1,2]),9);
  for(const line of ['답: ② 또는 ③','답: 2.5','답: ② 주의','정답: ②, ②','정답: 불명'])assert.equal(pdf.duplicateHeader(line,[2]),0);
});

test('Boxed prose joins while markers, headings, lists and numeric columns stay separate',()=>{
  for(const s of ['(subperiosteal\nabscess) 을 형성한다.','검사를 반드시 먼저 시행해야\n한다.','성장 속도만 알 수\n있을 뿐','subtype =\nIA/IB/IC']){
    assert.equal(pdf.ranges(s)[0][2],'pdf-space',s);
  }
  for(const s of ['① 하나\n② 둘','제목\n첫 줄','원인\n진단\n치료','표 | 수치\n항목 | 100','① 설명한다.\n다음 문장','문단\n\n다음 문단','X\nO']){
    assert.deepEqual(pdf.ranges(s),[],s);
  }
  for(const m of ['•','-','⮚','➤','🡺','⇨','→','①'])assert.equal(pdf.ranges(m+'\n항목')[0][2],'source-bullet-lead');
});

test('Bank-wide layout retains disjoint original ranges in every field',()=>{
  let count=0;
  for(const subject of data.subjects)for(const q of subject.items){
    count++;
    for(const text of [q.stem,...q.choices,q.originalAnswerText,q.learnerExplanation,q.questionExplanation,q.recoveredExplanation,q.bodyHtml].filter(Boolean)){
      let previous=0;
      for(const [a,b,kind] of pdf.ranges(text)){
        assert.ok(previous<=a&&a<b&&b<=text.length,subject.id+'~'+q.no);
        if(kind!=='source-bullet-lead')assert.match(text.slice(a,b),/^\s+$/u);
        previous=b;
      }
    }
  }
  assert.equal(count,data.count);
});

test('Unrelated or changed art cannot inherit a crop',()=>{
  const q=data.subjects.find(s=>s.id==='os').items.find(q=>q.no==='pdf-0065');
  assert.equal(pdf.originalTables(q,'changed',data.sourceDocuments[q.sourceDocument].pages,q.images_a),undefined);
});
