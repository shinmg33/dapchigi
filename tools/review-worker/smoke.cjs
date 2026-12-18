'use strict';
// Two authenticated Codex calls with a made-up, nonclinical item. No Firestore or live report.
const {decideWith}=require('./codex.cjs');
const q={source:'가상 전사 시험',year:2026,stem:'제시된 원문의 철자는?',choices:['library','libraryy'],
  originalQuestionText:'SCH library',originalAnswerText:'원문 표기는 SCH librrary입니다.',answer:[1]};
async function check(){
  let writing=false;
  const result=await decideWith()({q,category:'기타',message:'해설에서 librrary 철자만 원문과 맞춰 주세요.'},
    async()=>{writing=true;return true;});
  if(!writing||result?.patch?.answerMode!=='keep'||result.patch.explanation!=='원문 표기는 SCH library입니다.')
    throw Error('unexpected-verdict');
  console.log('Codex draft and verification passed. No application data was written.');
}
check().catch(e=>{
  console.error('Codex check failed.',/^codex-|^unexpected-/.test(e.message)?e.message:'Check CLI settings and network.');
  process.exitCode=1;
});
