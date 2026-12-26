'use strict';
// Usage: node tools/audit-bank.cjs [bank directory] [review.json]
// Read-only structural screening of packaged questions *after* runtime repairs.
// A flag requires source review. Neither a flag nor a clean row is a clinical judgment.
// Reports contain question IDs, document/region references and rule names only.
const fs=require('node:fs'), path=require('node:path');
function readData(root,file){
  const s=fs.readFileSync(path.join(root,file),'utf8');
  return JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));
}
const compact=s=>String(s||'').replace(/\s+/g,'');
const cues=/다음\s*(?:그림|사진|영상|그래프|도표|유행곡선)|아래\s*(?:그림|사진|영상|그래프|도표)|(?:그림|사진|영상|그래프|도표|유행곡선)(?:은|는|과\s*같|이\s*다음|을\s*보|에서\s*보|을\s*참고)|[<〈\[]\s*(?:그림|사진|영상)/;
const answerKeys=/(?:^|\n)\s*(?:정답|답)[ \t]*(?:[:：)]\s*)?([1-5①-⑤])(?:\s*번)?[.)]?[ \t]*(?=\n|$)/g;
const exam=/(?:^|\n|\/ )\s*(?:[1-4]\s*학년[^\n/]{0,24}|(?:예방|산부인과|외과|내과)학[^\n/]{0,12})\b\d{2}\s*-\s*(?:주|R)?\d+/;
function inspectBank(root,postprocess=x=>x){
  const C=require(path.join(root,'content-core.js'));
  const {subjects,sourceDocuments}=readData(root,'data.js');
  const {assets}=readData(root,'offline-data.js');
  C.restoreExams(subjects);
  const reviewed=require(path.join(root,'reviewed-bank.js'));
  const all=subjects.flatMap(s=>s.items.map(q=>postprocess(reviewed.apply(C.sourceQuestion({...q,sid:s.id})))));
  const key=q=>C.key(q.sid,q.no);
  const keys=new Set(all.map(key)), seen=new Set(), referencedAssets=new Set();
  const totals={}, bySubject={}, items=[];
  for(const q of all){
    const id=key(q), errors=new Set(), flags=new Set();
    const fail=condition=>errors.add(condition), review=condition=>flags.add(condition);
    const stem=q.stem||'', choices=q.choices||[], answer=q.answer||[];
    const raw=q.originalQuestionText||'';
    const explanation=C.explanationOf(q)||String(q.bodyHtml||'').replace(/<[^>]+>/g,'\n').trim();
    const pages=q.sourcePages||[], answerPages=q.sourceAnswerPages||[];
    const document=sourceDocuments[q.sourceDocument];
    const questionFigures=!!(q.questionFigureRegions?.length || q.images?.length&&!q.hideQuestionFigures ||
      q.sharedCase?.images?.length || q.sharedCase?.regions?.length || C.figurePage(q,[],sourceDocuments) ||
      Object.keys(q.choiceMedia||{}).length || q.sourceTables?.question?.length);
    const answerFigures=!!(q.images_a?.length||q.answerFigures?.length||q.sourceTables?.explanation?.length);
    if(seen.has(id))fail('duplicate-id');
    seen.add(id);
    if(!C.validId(String(q.no))||!C.validId(q.sid))fail('invalid-id');
    if(!stem.trim()&&!questionFigures||q.stemMissing||C.missingPrompt(q))review('missing-prompt');
    if(choices.some(s=>!s.trim()))fail('blank-choice');
    if(new Set(answer).size!==answer.length || answer.some(n=>!Number.isInteger(n)||n<1||n>choices.length))fail('invalid-key');
    if(choices.length&&/[?？]\s*[1-5①-⑤](?:번)?\s*$/.test(stem))review('inline-number-after-stem');
    if(q.shortAnswer&&(choices.length||answer.length))fail('written-with-choices');
    if(q.oxAnswers && (q.oxAnswers.length!==stem.split(' / ').length-1||q.oxAnswers.some(o=>!['O','X'].includes(o))))fail('invalid-ox');
    if(choices.filter(s=>(s.match(/\|/g)||[]).length>=2).length>=2 &&
      (choices.some(s=>/^\s*(?:=|(?:RR|OR|AR)\s*=)/i.test(s)) || /주\d+번/.test(q.source)))review('table-as-options');
    if(choices.length>0&&choices.length<5){
      if(choices.length===4&&/[⑤➄❺]/.test(explanation)&&!q.sourceGroup?.length)review('fifth-in-explanation');
      if(choices.some(s=>/(?:\s[5S]\s+[가-힣]|[⑤➄❺]\s*.)/.test(s)))review('merged-option');
      if(choices.length===4&&/(?:[.!?]|니다|증상)(?:직업성 천식|크롬|페인트칠|카드뮴)$/.test(explanation))review('unmarked-tail');
      if(choices.length===4&&raw.split('\n').length>=6&&/①.*②.*③.*[④➃]/s.test(raw)
        &&!q.sharedCase&&!q.sourceGroup?.length)review('extra-source-row');
    }
    if(!choices.length&&!q.shortAnswer&&!q.oxAnswers&&/①.*②.*③.*[④➃].*⑤/s.test(raw))review('original-options');
    const nonBlank=choices.map(compact).filter(t=>t!=='(원문공란)');
    if(new Set(nonBlank).size!==nonBlank.length&&!q.choiceMedia)review('duplicate-option');
    if(/(?:^|\n| \/ )(?:정답|답)\s*[:：)]\s*[1-5①-⑤]|(?:정답|답)[:：]\s*[①-⑤]/.test(stem))review('answer-in-stem');
    if(choices.some(s=>/(?:정답|해설|출처)\s*[:：]|(?:^|\s)정?답\s*(?:[:：)]|[①-⑩1-9]|[OX]\b)|(?:\s|\/)Ref\.\s|참고문헌/i.test(s)))review('answer-in-choice');
    const first=explanation.split('\n')[0].trim();
    if(first.length>=3&&choices.some(s=>s.includes('\n'+first)))review('repeated-answer-line');
    const marked=[...explanation.matchAll(answerKeys)].map(m=>Number(m[1].normalize('NFKC')));
    if(!q.answerResolution&&!q.sourceExplanationDisputed&&answer.length===1){
      if(marked.length&&!marked.includes(answer[0]))review('printed-answer-disagrees');
      if(/(?:정답|답)\s*[:：]?\s*[①-⑤1-5]\s*(?:번)?\s*(?:→|🡪|->|⇒)\s*[①-⑤1-5]/u.test(explanation))review('printed-correction');
    }
    if(new Set(marked).size>1&&!q.sourceGroup?.length&&!q.relatedSourceExplanations?.length)review('multiple-printed-answers');
    if(!q.sharedCase&&!q.sourceGroup?.length&&(exam.test(stem)||exam.test(choices.join('\n'))))review('second-exam-in-question');
    if(!q.sharedCase&&!q.sourceGroup?.length&&exam.test(raw))review('other-exam-in-source');
    if((stem.length>680&&/(?:요약|정리|단원|국시|제\s*\d+\s*장|[0-9]-[0-9]+\.)/.test(stem))||stem.length>1450)review('concept-or-mixed-stem');
    if(/♘|�|[\ue000-\uf8ff]/u.test([stem,...choices].join('\n')))review('broken-glyph');
    // Compare each printed pair, not the first grade against the newest year.
    for(const match of q.source.matchAll(/\b(19\d\d|20\d\d)\b(?:\s+([1-4])\s*학년)?/g)){
      const year=Number(match[1]),grade=match[2];
      const tags=(q.examTags||[]).filter(t=>t.year===year);
      if(!tags.length&&year!==q.year&&!(q.years||[]).includes(year))review('source-year');
      if(grade&&tags.length&&!tags.some(t=>String(t.grade)===grade))review('source-grade');
    }
    if(/주\d+번/.test(q.source)&&choices.length)review('written-label-on-mcq');
    if(!q.section?.trim())review('section-empty');
    if(q.sharedCase?.peer&&!keys.has(C.key(q.sid,q.sharedCase.peer)))fail('missing-case-peer');
    for(const entry of q.sourceGroup||[])if(!keys.has(C.key(q.sid,entry.no)))fail('missing-group-peer');
    if(q.sourcePair&&!keys.has(C.key(q.sid,q.sourcePair)))fail('missing-exam-pair');
    const image=src=>{
      if(typeof src!=='string'||!Object.hasOwn(assets,src))fail('image-not-in-manifest');
      else referencedAssets.add(src);
    };
    for(const list of [q.images,q.images_a,q.sourceImages,q.sourceAnswerImages,q.sharedCase?.images])for(const src of list||[])image(src);
    for(const [part,list] of [['question',pages],['explanation',answerPages],['questionFigure',q.questionFigureRegions],
      ['answerFigure',q.answerFigures],['shared',q.sharedCase?.regions],['choice',Object.values(q.choiceMedia||{})]]){
      for(const region of list||[]){
        image(region.src);
        const [left,top,right,bottom]=region.rect||[], [w,h]=region.size||[];
        if(![left,top,right,bottom,w,h].every(Number.isFinite)||left<-.05||top<-.05||right>w+.05||bottom>h+.05||
          right<=left||bottom<=top)fail('crop-out-of-bounds');
        if((part==='question'||part==='explanation')&&document?.pages?.[region.page-1]!==region.src)fail('source-page-mismatch');
        if((list?.length===1)&&(part==='question'||part==='explanation')&&(bottom-top<12||right-left<25))review('thin-crop');
      }
    }
    if(!pages.length&&!q.sourceImages?.length)review('no-question-source');
    if(!answerPages.length&&!q.sourceAnswerImages?.length&&!q.sourceCombined)review('no-answer-source');
    if(!q.sourceCombined&&pages.length&&answerPages.length&&pages.at(-1).src===answerPages[0].src){
      // The same asset may have been clipped in PDF points and in bitmap pixels.
      const p=pages.at(-1).rect, scale=pages.at(-1).size;
      const a=answerPages[0].rect?.map((v,i)=>v*scale?.[i%2]/answerPages[0].size?.[i%2]);
      // Columns on the same page can share y coordinates without overlapping.
      if(p&&a&&Math.min(p[2],a[2])-Math.max(p[0],a[0])>0){
        if(Math.min(p[3],a[3])-Math.max(p[1],a[1])>15)review('overlapping-source-regions');
        if(a[1]-p[3]>50)review('uncovered-source-gap');
      }
    }
    if(!questionFigures&&!q.photoQuestion&&cues.test(stem))review('possible-missing-figure');
    if(q.choiceMediaMissing?.length)review('incomplete-choice-media');
    if(!explanation&&!answerFigures)review('no-text-explanation');
    if(!answerFigures&&/추출된 원문에는 추가 텍스트 설명이 없습니다|^(?:정답|답)?\s*[:：)]?\s*[1-5①-⑤]\s*번?[.)]?$/.test(explanation)){
      if(compact(raw).length>compact(stem+choices.join('')).length+60)review('solution-in-question');
      else review('answer-only');
    }
    if(!answerFigures&&/(?:아래|다음|첨부된|위)\s*(?:의\s*)?(?:그림|사진|도표|그래프|표)\s*(?:참조|참고|에|와|를|은|는|과)|(?:그림|사진|그래프)\s*참조/.test(explanation))review('possible-missing-answer-image');
    if(q.sourcePageFallback)review('whole-page-fallback');
    if(q.sourceCombined&&!q.questionSourceAfterAnswer)review('combined-source');
    const entry={id,document:q.sourceDocument,page:q.pdfPage,answerPage:q.sourceAnswerStartPage,
      errors:[...errors],review:[...flags]};
    items.push(entry);
    for(const rule of [...errors,...flags])totals[rule]=(totals[rule]||0)+1;
    const subject=bySubject[q.sid]||={count:0,errors:0,review:0};
    subject.count++; if(errors.size)subject.errors++; if(flags.size)subject.review++;
  }
  return {method:'offline runtime structure and source metadata; no clinical inference or pixel inspection',
    count:items.length,distinct:keys.size,manifestImages:Object.keys(assets).length,referencedImages:referencedAssets.size,
    errors:items.filter(x=>x.errors.length).length,review:items.filter(x=>x.review.length).length,totals,bySubject,items};
}
module.exports={inspectBank};
if(require.main===module){
  const {items,...stats}=inspectBank(path.resolve(process.argv[2]||'.'));
  if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify({...stats,items},null,2)+'\n');
  console.log(JSON.stringify(stats,null,2));
  if(stats.errors)process.exitCode=1;
}
