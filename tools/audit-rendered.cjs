'use strict';
// Additional checks over the effective text, not just the import. Never
// assign an answer or crop from a warning. Emit IDs only.
const path=require('node:path');
const load=file=>require(path.resolve(__dirname,'..',file));
const C=load('content-core.js');
const R=load('reviewed-bank.js');
const compact=x=>x.replace(/[\s\u00ad\u200b]/g,'');
const fragments=new Set(['uro~235','uro~266','uro~285','uro~301','uro~327','uro~329','uro~352']);
function risks(q){
 const {stem:s,choices:c,answer:a}=q,raw=q.originalQuestionText||'',problems=[];
 if(q.answerFragment||fragments.has(C.key(q.sid,q.no)))return [];
 if(R.detectLetterChoices(q))problems.push('unparsed-letter-choices');
 if(q.choiceLabels){
   const validLabels=q.choiceLabels.length===c.length&&c.every((_,i)=>q.choiceLabels[i]===R.label(q,i+1));
   const validKey=q.intakeKind==='ungraded'
     ? q.manualReview===true&&q.flag===true&&a.length===0&&!q.answerText
     : a.length>0&&String(R.letterKey(q.answerText,q.choiceLabels))===String(a);
   if(!validLabels||!validKey)problems.push('invalid-letter-key');
 }
 if(c.length&&c.some(t=>/(?:정답|해설|답)\s*[:：]|(?:^|\n)-{20,}|복원된 보기|(?:정답|답)\s*[1-5]번.{0,4}\/\s*ref\./i.test(t)))problems.push('choice-boundary');
 if(c.length>1&&c.every(t=>/기술하시오[.]?$/.test(t)))problems.push('written-subparts');
 if(c.length&&s.includes(' / ')&&/(?:#17|부인과, 기타|\/ 풀이)$/.test(s))problems.push('suffix');
 if(!c.length&&/(\n|^)1[.)] [^\n]*2[.)] [^\n]*3[.)] [^\n]*4[.)] [^\n]*5[.)] [^\n]+$/.test(raw)&&!s.includes('5)'))problems.push('omitted-inline-options');
 if(!c.length&&/\nA\. [^\n]+\nB\. [^\n]+\nC\. [^\n]+\nD\. [^\n]+\nE\. [^\n]+$/.test(raw)&&!s.includes('1)'))problems.push('lost-ABCDE');
 if(c.length&&c.length<5&&/④\s*⑤\s*\S/.test(raw)&&!q.shortAnswer)problems.push('numbering-gap');
 if(c.length&&a.some(i=>!Number.isInteger(i)||i<1||i>c.length||/\(원문 공란\)/.test(c[i-1])))problems.push('invalid-grading');
 if(/^해설\s*[:：]?\s*$/.test(C.explanationOf(q)))problems.push('empty-explanation-header');
 // Look for an omitted nontrivial sentence after the last line of a printed choice.
 const m=raw.match(/[①-⑳]/g)?.join('');
 if(m==='①②③④⑤'&&c.length===5){
  const lines=raw.split(/[①-⑤]/).slice(1);
  for(let i=0;i<5;i++){
    const x=lines[i].trim().split('\n'),c0=compact(c[i]);
    if(x.length>1&&compact(x[0])===c0&&x[1].length>=5&&
      (s.includes(x[1])||/[가을를이은는]$/.test(c[i]))&&
      /(?:한다|니다|필요하다|된다|인다|이다|없다)\.$/.test(x[1])&&!/^[①-⑤](?:번)?/.test(x[1])) problems.push('wrapped-option:'+String(i+1));
  }
 }
 return problems;
}

function inspect(){
 const bank=load('tools/review-worker/start.cjs').load();
 global.katex=load('vendor/katex.min.js');
 load('formula-data.js');
 load('formula.js');
 load('offline-data.js');
 global.SCHContentCore=C;
 global.SCHContent={originals:bank};
 global.window=global;
 try {load('figure-editor.js');} finally {delete global.window;}
const counts={}, flags={};
const inc=(k,by=1)=>counts[k]=(counts[k]||0)+by;
const report=(k,id)=>{const group=flags[k]??=[];if(!group.includes(id))group.push(id)};
const seenFormulas=new Set, seenArt=new Set, assets=DAPCHIGI_OFFLINE.assets;
const rect=r=>r?.rect?.map((v,i)=>v/r.size[i%2]);
function overlap(r,b) {
  if(!r?.rect || !b?.rect || r.src!==b.src)return 0;
  const [x,y,X,Y]=rect(r), [u,v,U,V]=rect(b);
  return Math.max(0,Math.min(X,U)-Math.max(x,u))*Math.max(0,Math.min(Y,V)-Math.max(y,v))/((X-x)*(Y-y));
}
for(const [id,q] of bank){
  for(const code of risks(q))report(code,id);
  inc('questions');
  if(q.choiceLabels)inc('letterChoices');
  const diagrams=q.answerFigures?.filter(f=>f.diagramText)||[];
  if(!diagrams.length&&R.diagramCandidate(C.explanationOf(q)||''))report('diagramCue',id);
  for(const figure of diagrams){
    inc('inlineDiagrams');
    if((C.explanationOf(q)||'').split(figure.diagramText).length!==2||!figure.diagramAlt)report('staleDiagram',id);
  }
  const doc=DAPCHIGI.sourceDocuments[q.sourceDocument];
  const pages=q.sourcePages||[], replies=q.sourceAnswerPages||[];
  const aText=C.explanationOf(q)||'';
  if(!pages.length||!doc)report('missingDocument',id);
  const inspect=(r,type)=>{
    if(!r)return;
    const src=typeof r==='string'?r:r.src;
    inc('references');
    if(!(src in assets))report('missingManifestAsset',id);
    if(r.page && doc?.pages[r.page-1]!==src)report(type+'PageMismatch',id);
    if(!r.rect)return;
    inc('rectangles');
    if(r.rect.length!==4 || r.size?.length!==2||r.size.some(x=>!(x>0)))return report(type+'BadRect',id);
    const [x,y,X,Y]=rect(r);
    if(!(x>=-1e-5&&y>=-1e-5&&X<=1.00001&&Y<=1.00001&&x<X&&y<Y))report(type+'BadRect',id);
    if(type==='prompt' && replies.some(b=>overlap(r,b)>.45))report('promptInExplanation',id);
    if(type==='answer' && pages.some(b=>overlap(r,b)>.45))report('explanationInPrompt',id);
  };
  pages.forEach(r=>inspect(r,'source'));
  replies.forEach(r=>inspect(r,'sourceAnswer'));
  for(const r of [...q.sourceImages||[],...q.sourceAnswerImages||[]])inspect(r,'legacy');
  const prompt=[...q.questionFigureRegions||[],...Object.values(q.choiceMedia||{}),...q.sharedCase?.images||[]];
  const answer=[...q.answerFigures||[]];
  for(const [side,images,art] of [['q',q.images,prompt],['a',q.images_a,answer]]){
    for(const src of images||[]){
      inspect(src,'raw');
      const overlay=SCHFigure.annotated(q,side==='a',src);
      if(overlay){
        seenArt.add(id+'|'+side+'|'+src);
        inc('annotated');
      }
      if(q.sourceTableImages?.[side==='q'?'question':'explanation']?.includes(src))continue;
      if(side==='q' && (q.hideQuestionFigures||q.questionFigureRegions?.length))continue;
      art.push(overlay||src);
    }
  }
  prompt.forEach(r=>inspect(r,'prompt'));
  answer.forEach(r=>inspect(r,'answer'));
  if(prompt.some(r=>answer.some(b=>r===b||overlap(r,b)>.99)))report('sameImageBothSides',id);
  if(!prompt.length&&!q.questionNotice&&!q.sourceCombined&&!q.photoQuestion&&/(?:다음|아래|위의?)\s*(?:그림|사진|도표|영상|심전도|표\s*는)|(?:사진|영상|소견|심전도)(?:은|는)?\s*(?:다음과 같다|이다)/.test(q.stem||''))report('promptImageCue',id);
  if(!answer.length && /(?:아래|다음|위의?)\s*(?:그림|사진|도표|심전도|표\s*는)|(?:그림|사진|표)\s*(?:참조|첨부)/.test(aText))report('explanationImageCue',id);
  if(!answer.length&&!aText&&!q.sourceCombined&&!q.sourceAnswerImages?.length)report('unrepresentedAnswer',id);
  for(const [field,text] of [['stem',q.stem],['explanation',aText],['shared',q.sharedCase?.text],...(q.choices||[]).map((v,i)=>['choice:'+i,v])]){
    if(typeof text!=='string'||!text)continue;
    inc('fields');
    const tables=(field==='stem'?q.sourceTables?.question:field==='explanation'?q.sourceTables?.explanation:[])||[];
    for(const t of tables){
      inc('tables');
      if(t.region)inspect(t.region,'table');
      if(!(t.start>=0 && t.end>t.start && t.end<=Array.from(text).length))report('tableRange',id);
      if(t.cells?.some(row=>row.some(([x,y])=>x<0||x>y||y>t.end-t.start)))report('tableCells',id);
    }
    if(SCHMath.layouts(q,field,text,tables).length<tables.length)report('formulaOverTable',id);
    const result=SCHMath.restore(q,field,text);
    const changes=SCHMath.changes(q,field,text);
    for(const e of changes)seenFormulas.add(id+'|'+field+'|'+e.before);
    inc('mathTokens',SCHMath.tokens(result).length);
    if(SCHMath.validate(result))report('invalidMath',id);
    if(/(^|\n)\s*[^\n]{1,40}=\s*\n\s*[×xX]\s*(?:10|100|1000|10000)\s*\n/.test(result))report('brokenFraction',id);
  }
  const next=bank.get(q.sid+'~'+(Number(q.no)+1));
  if(next && !next.answerFragment && !q.sourceGroup && !fragments.has(C.key(next.sid,next.no))){
    const stem=compact(next.stem).slice(0,23);
    if(stem.length>14 && compact(aText).includes(stem) && !compact(q.stem).includes(stem))report('nextStemInExplanation',id);
    const answer=compact(C.explanationOf(next)).slice(0,38);
    if(q.recoveredExplanation===aText && answer.length===38 && compact(aText).includes(answer))report('nextAnswerInRecovery',id);
  }
}
for(const e of SCHFormulaData)if(!seenFormulas.has(e.key+'|'+e.field+'|'+e.before))report('staleFormula',e.key);
for(const e of SCHPageArtwork)if(!seenArt.has(e.key+'|'+e.side+'|'+e.src))report('staleArt',e.key);
counts.formulaReplacements=seenFormulas.size;

 const warnings=new Set(['diagramCue','promptImageCue','explanationImageCue','sameImageBothSides','promptInExplanation',
   'explanationInPrompt','unrepresentedAnswer','formulaOverTable','nextStemInExplanation','nextAnswerInRecovery']);
 const errors=Object.fromEntries(Object.entries(flags).filter(([k])=>!warnings.has(k)));
 return {counts,errors,flags};
}
module.exports={inspect,risks};
if(require.main===module){
  const {counts,errors,flags}=inspect();
  console.log(JSON.stringify({counts,errors,warnings:Object.fromEntries(Object.entries(flags).map(([k,v])=>[k,v.length]))},null,2));
  if(process.argv[2])require('node:fs').writeFileSync(process.argv[2],JSON.stringify({counts,errors,flags},null,2)+'\n');
  if(Object.keys(errors).length)process.exitCode=1;
}
