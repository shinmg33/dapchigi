'use strict';
// Synthetic reports only. No user accounts, network or local model required.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../content-core.js');
const {decideWith}=require('../tools/review-worker/codex.cjs');
const {filesFor,imageBytes}=require('../tools/review-worker/pc-bank.cjs');
const {createHash}=require('node:crypto');
const {releaseGuard}=require('../tools/review-worker/start.cjs');
const src='assets/sources/test/p0001.webp',next='assets/sources/test/p0002.webp';
const page={src,page:1,rect:[0,0,500,450],size:[500,1000]};
const answer={...page,page:2,src:next,rect:[0,0,500,310]};
const q={sid:'test',no:'4',source:'연습 문제',sourceDocument:'example.pdf',sourcePages:[page],
  sourceAnswerPages:[answer],stem:'기호는?',choices:['가','나','다','라'],answer:[1],
  originalAnswerText:'답 1\n해설은 다음과 같다.'};
const task={q,category:'문제·선지',message:'[원문 대조] 보기가 빠지거나 번호·순서가 달라요.'};
const draft={decision:'fix',reason:'마지막 보기를 복원했습니다.',stem:'',choices:[...q.choices,'마'],
  before:'',after:'',answers:[1],medical:false,stemMissing:false,ungraded:false,figure:[],figureAction:'keep'};
const ok={agree:true,medical:false,sourceVerified:true,answers:[1],evidence:[]};
const yes=async()=>true,parse=s=>JSON.parse(s.split('\n').at(-1));
function setup(t){
  const previous=globalThis.DAPCHIGI;
  globalThis.DAPCHIGI={sourceDocuments:{'example.pdf':{pages:[src,next]}}};
  t.after(()=>{globalThis.DAPCHIGI=previous;});
}
const decide=run=>decideWith(run,()=>assert.fail('unexpected medical verification'),()=>[next,src]);
const fixture=Buffer.from('verified image'), expected=createHash('sha256').update(fixture).digest('hex').slice(0,16);
test('the worker uses the separate media site for cropped pictures and the app site for PDF pages',async()=>{
  const picture='assets/img/pm/p0769_1.webp',urls=[];
  const files=filesFor({...q,images:[picture]});
  assert.deepEqual(files,[src,next,picture]);
  for(const f of files)await imageBytes(f,expected,async(url,max)=>{
    urls.push(url);assert.equal(max,16000000);return fixture;
  });
  assert.deepEqual(urls,[
    'https://shinmg33.github.io/dapchigi/'+src,
    'https://shinmg33.github.io/dapchigi/'+next,
    'https://shinmg33.github.io/dapchigi-media/'+picture
  ]);
});
test('a failed host or stale image falls back only to the pinned copy with the same manifest hash',async()=>{
  for(const wrong of [false,true]){
    const urls=[];
    const result=await imageBytes(src,expected,async url=>{
      urls.push(url);
      if(urls.length===1){if(wrong)return Buffer.from('bad');throw Error('offline');}
      return fixture;
    });
    assert.equal(result,fixture);assert.equal(urls.length,2);
    assert.match(urls[1],/^https:\/\/raw\.githubusercontent\.com\/shinmg33\/dapchigi\/[0-9a-f]{40}\/assets\/sources\/test\/p0001\.webp$/);
  }
});
test('an unverifiable image is never silently dropped or passed to the reviewer',async()=>{
  await assert.rejects(imageBytes(src,expected,async()=>Buffer.from('unknown')),/image-integrity/);
  await assert.rejects(imageBytes(src,expected,async()=>{throw Error('offline');}),/image-download/);
  let calls=0;
  for(const file of ['assets/img/../private.webp','assets/img/url?file=x.webp','some.pdf'])
    await assert.rejects(imageBytes(file,expected,async()=>{calls++;return fixture;}),/image-integrity/);
  assert.equal(calls,0);
});
test('unclear first pass or invalid span triggers one targeted repair and a blind second reading',async t=>{
  setup(t);
  for(const initial of [{decision:'unclear',reason:'원문 확인 필요'},{...draft,before:'없는 부분',after:'교체'}]){
    let calls=0;
    const result=await decide(async(p,s,search)=>{
      const data=parse(p);
      assert.equal(search,false);
      assert.equal(data.answerPages[0].image,1);
      assert.equal(data.pages[0].image,2);
      if(!calls++)return initial;
      if(!s.properties.agree){assert.ok(data.retry.reason);return draft;}
      assert.ok(s.properties.sourceVerified);assert.deepEqual(data.proposed.choices,draft.choices);
      assert.doesNotMatch(p,/"retry":|"report":|검토용 비밀 예시/);return ok;
    })({...task,instruction:'검토용 비밀 예시'},yes);
    assert.deepEqual(result.patch.choices,draft.choices);
    assert.deepEqual(result.metrics,{modelCalls:3,secondLook:true});
    assert.equal(calls,3);
  }
});
test('a rejected draft requires a material change, and the revised version needs its own check',async t=>{
  setup(t);
  for(const altered of [true,false]){
    let drafts=0,checks=0;
    const result=await decide(async(p,s)=>{
      if(!s.properties.agree)return !drafts++||!altered?draft:{...draft,choices:[...q.choices,'바']};
      return !checks++?{...ok,agree:false,reason:'마지막 글자가 잘못되었습니다.'}:ok;
    })(task,yes);
    assert.equal(!!result.patch,altered);assert.equal(drafts,2);assert.equal(checks,altered?2:1);
    if(altered)assert.equal(result.patch.choices.at(-1),'바');
  }
});
test('an explanation-only source continuation is compared to the actual answer page',async t=>{
  setup(t);
  const message='[원문 대조] 해설이 빠지거나 잘렸어요.\n원문과 비교해서 잘못 옮긴 부분을 수정해 주세요.';
  assert.equal(C.reportCategory(task.category,message),'해설');
  assert.equal(C.reportCategory(task.category,message+'\n보기도 빠졌어요.'),task.category);
  const after='해설은 다음과 같다.\n원문 표의 1행과 2행을 비교한다.';
  const proposal={...draft,choices:[],before:'해설은 다음과 같다.',after,reason:'원문 해설 복원'};
  for(const agree of [true,false]){
    const result=await decide(async(p,s,search)=>{
      assert.equal(search,false);
      if(!s.properties.agree)return proposal;
      assert.ok(s.properties.sourceVerified);assert.match(p,/해설 전체/);
      return {...ok,sourceVerified:agree};
    })({...task,message},yes);
    assert.equal(!!result.patch,agree);
    if(agree)assert.equal(result.patch.explanation,'답 1\n'+after);
  }
  assert.ok(!(await decide(async(_,s)=>s.properties.agree?ok:proposal)({...task,message:message+'\n보기도 빠졌어요.'},yes)).patch);
});
test('declining both passes stops at two and losing ownership cancels the repair',async t=>{
  setup(t);
  let n=0;
  const run=decide(async()=>{n++;return {decision:'unclear',reason:'근거 부족'};});
  const result=await run(task,yes);
  assert.equal(n,2);assert.ok(!result.patch);assert.match(result.reason,/재검토/);
  await assert.rejects(run(task,yes,async()=>false),/ownership/);assert.equal(n,3);
});
test('similar explanations cannot change a key or clear a dispute without verification',async t=>{
  setup(t);
  const changed={...draft,answers:[2],medical:true};
  let searches=0;
  const run=decideWith(async(p,s,search)=>{
    if(!s.properties.agree)return changed;
    assert.equal(search,true);assert.match(p,/who\.int/);searches++;
    return {...ok,answers:[2],medical:true};
  },async()=>['https://who.int/'],()=>[src,next]);
  assert.ok(!(await run(task,yes)).patch);assert.equal(searches,2);
  assert.ok(!(await run({...task,q:{...q,manualReview:true}},yes)).patch);assert.equal(searches,2);
});
test('shared images and per-choice source pages are included without accepting arbitrary paths',()=>{
  assert.deepEqual(filesFor({...q,images:['assets/img/test/a.jpeg','img/test/b.PNG'],
    sharedCase:{images:['assets/img/test/c.jpg','assets/img/../bad.jpg']}}),
    [src,next,'assets/img/test/a.jpeg','img/test/b.PNG','assets/img/test/c.jpg']);
  assert.deepEqual(filesFor({...q,sourceAnswerPages:[],choiceMedia:{1:answer},
    sharedCase:{images:['assets/img/test/one.webp','../bad.webp','https://www.example.org/p.webp']}}),
    [src,next,'assets/img/test/one.webp']);
});
test('retry cannot bypass the medical evidence requirement by relabeling a continuation as transcription',async t=>{
  setup(t);
  let round=0,checks=0;
  const run=decideWith(async(p,s,search)=>{
    if(!s.properties.agree)return {...draft,choices:[],before:q.originalAnswerText,
      after:q.originalAnswerText+'\n비교 지표는 10이다.',medical:++round===1};
    assert.equal(search,true);return {...ok,medical:round===1};
  },async()=>{checks++;return [];},()=>[src,next]);
  const result=await run({...task,message:'[원문 대조] 해설이 빠지거나 잘렸어요.'},yes);
  assert.equal(checks,2);assert.ok(!result.patch);
});
test('the same import hash cannot conceal a stale repaired bank',async()=>{
  const local={version:'a',questionHash:'unchanged'};
  let live={...local},core='first',reads=0;
  const check=releaseGuard(async url=>{
    if(url.includes('version.json'))return Response.json(live);
    reads++;return new Response(core);
  },local,Buffer.from('first'));
  await check();await check();assert.equal(reads,1);
  live={...local,version:'b'};core='different';await assert.rejects(check(),/question-release/);
  core='first';await check();assert.equal(reads,3);
  live.questionHash='changed';await assert.rejects(check(),/question-release/);
});
test('only the exact following question can be removed from a recovered answer, after two readings',async t=>{
  setup(t);
  const before='\n11. 다른 문항의 기호는?\n① 가\n② 나\n③ 다\n답 2';
  const item={...q,recoveredExplanation:q.originalAnswerText+before};
  const message='[원문 대조] 원문과 비교해서 잘못 옮긴 부분을 수정해 주세요.\n뒷 문항까지 해설로 들어갔어요';
  assert.equal(C.reportCategory(task.category,message),'해설');
  for(const trim of [before,before.slice(1),before.slice(0,-3)]){
    const result=await decide(async(p,s)=>{
      if(s.properties.agree){assert.match(p,/다음 문항에만/);return ok;}
      assert.equal(parse(p).candidate.before,before);
      return {...draft,choices:[],before:trim,after:'',reason:'해설 경계 복원'};
    })({...task,message,q:item},yes);
    if(trim.endsWith('답 2'))assert.equal(result.patch.explanation,q.originalAnswerText);
    else assert.ok(!result.patch);
  }
});
test('the six checked answer boxes stop before the next question without changing IDs or keys',()=>{
  const bank=require('../tools/review-worker/start.cjs').load();
  for(const [no,bottom] of [[560,450],[717,327],[796,708],[885,449],[894,604],[913,149]]){
    const item=bank.get('pm~'+no);
    assert.deepEqual(item.answer,({560:[],717:[4],796:[2],885:[3],894:[5],913:[4]})[no]);
    assert.equal(item.manualReview,no===560);
    assert.equal(item.sourceAnswerPages.length,1);
    assert.equal(item.sourceAnswerPages[0].rect[3],bottom);
    assert.equal(C.explanationOf(item),item.originalAnswerText);
  }
  assert.doesNotMatch(C.explanationOf(bank.get('pm~717')),/사회역학/);
  assert.equal(bank.get('pm~718').sourceTables,undefined);
  assert.match(C.explanationOf(bank.get('pm~718')),/다학제적 접근이 필수적/);
});
