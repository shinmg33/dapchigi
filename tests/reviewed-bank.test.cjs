'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../content-core.js'),R=require('../reviewed-bank.js'),F=require('../filters.js');
const {load,releaseGuard}=require('../tools/review-worker/start.cjs');
const {inspectBank}=require('../tools/audit-bank.cjs');
const rendered=require('../tools/audit-rendered.cjs');
const {assertActiveIds}=require('./bank-cohort.cjs');
const root=path.resolve(__dirname,'..'),bank=load(),get=id=>bank.get(id);

test('Reviewed baselines remain compatible with published revisions and original IDs',async()=>{
  const raw=fs.readFileSync(path.join(root,'data.js'),'utf8');
  const data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
  global.DAPCHIGI=data;
  C.restoreExams(data.subjects);
  const applied=[];
  const revisions = require('../bank/manifest.json').revisions;
  for(const subject of data.subjects)for(const item of subject.items){
    const base=C.sourceQuestion({...item,sid:subject.id});
    const q=R.apply(base),id=C.key(q.sid,q.no),worker=get(id);
    assert.ok(worker,id);
    assert.equal(await C.basis(q),await C.basis(worker),id);
    if (!revisions[id])
      assert.deepEqual([q.source,q.stem,q.choices,q.answer,q.sourceAudit],[worker.source,worker.stem,worker.choices,worker.answer,worker.sourceAudit],id);
    if(q===base)continue;
    applied.push(id);
    assert.equal(C.key(base.sid,base.no),id);
    assert.equal(await C.basis(base),await C.basis(q),id);
    assert.equal(R.apply(q),q,id);
    assert.equal(R.apply({...base,stem:base.stem+'!'}).sourceAudit,undefined,id);
    const live={...base,adminCorrection:{enabled:true,revision:1}};
    assert.equal(R.apply(live),live,id);
    assert.equal(C.effective(q,{enabled:true,answerMode:'keep',explanation:'이미 게시한 해설'}).adminCorrection.explanation,'이미 게시한 해설');
    if(q.answer.length && base.answer.length && q.answer.join()!==base.answer.join())
      assert.deepEqual(q.answer.map(n=>q.choices[n-1]),base.answer.map(n=>base.choices[n-1]),id);
    if(q.choices.length!==base.choices.length||q.answer.join()!==base.answer.join())
      assert.notEqual(q.gradingVersion,base.gradingVersion,id);
  }
  assert.deepEqual(applied.sort(),[...R.ids].sort());
  assertActiveIds(bank.keys());
});
test('Source transcriptions, split keys and uncertain answers',()=>{
  const q=get('pedi~506');
  assert.equal(q.choices.length,8);
  assert.equal(q.choices[3],'성홍열');
  assert.deepEqual(q.answer,[4]);
  assert.equal(get('pedi~507').choices[6],'홍역');
  assert.equal(get('eye~pdf-0149').shortAnswer,true);
  assert.equal(get('eye~pdf-0149').choices.length,0);
  assert.match(get('og~330').stem,/HSIL/);
  assert.equal(get('og~330').choices.length,5);
  assert.deepEqual(get('og~330').answer,[2]);
  assert.ok(get('og~330').priorReading.stem);
  assert.ok(q.priorReading['ch-2']&&q.priorReading['source-explain']);
  assert.ok(get('pm~918').priorReading['recovered-explain']);
  for(const [id,page] of [['pedi~823',430],['su~658',328]]){
    const [region]=get(id).questionFigureRegions;
    assert.equal(region.page,page);
    assert.ok(region.rect[3]>region.rect[1]&&region.rect[2]>region.rect[0]);
  }
  for(const id of ['su~350','og~34','ns~90','ns~321','em~417','em~525','em~547','pedi~1355','pedi~890'])
    assert.deepEqual(get(id).answer,[],id);
  for(const id of ['uro~359','pedi~197'])assert.ok(get(id).answerFragment,id);
  assert.ok(get('ob~154').answerFigures.length&&get('ns~457').answerFigures.length);
  for(const id of ['rm~150','ps~21']){
    assert.deepEqual(get(id).images,[]);
    assert.ok(get(id).images_a.length);
  }
  for(const id of ['lm4~pdf-0129','ps~352-1'])assert.ok(get(id).answerFigures.length,id);
  assert.ok(get('uro~267').images_a.includes('assets/img/uro/p0268_1.webp'));
  for(const id of ['pm~769','pm~773','pm~776','pm~783','pm~786','pm~790','pm~869','pm~918']){
    const a=get(id),b=get('pm~'+(Number(a.no)+1));
    assert.ok(!a.recoveredExplanation,id);
    assert.ok(!C.explanationOf(a).replace(/\s/g,'').includes(b.stem.replace(/\s/g,'').slice(0,28)),id);
  }
  for(const no of ['4','68','111','169','175','218']){
    const x=get('rm~'+no);
    assert.ok(!x.source.includes('2023')&&!F.matchesYear(x,2023,'exact','3'));
  }
  for(const year of [2018,2019])assert.ok(F.matchesYear(get('ns~208-2'),year,'exact','3'));
});
test('Reject regressions across every published import, including source text and math layouts',()=>{
  const audit=inspectBank(root);
  assert.equal(audit.count,audit.distinct);
  assert.equal(audit.count,bank.size);
  assert.deepEqual(audit.items.filter(q=>q.errors.length),[]);
  for(const id of ['ent~183-1','uro~305','uro~305-1','uro~320'])
    assert.ok(!audit.items.find(q=>q.id===id).review.includes('overlapping-source-regions'),id);
  for(const code of ['answer-in-choice','answer-in-stem','table-as-options','source-grade','source-year','broken-glyph','merged-option','second-exam-in-question','printed-answer-disagrees'])
    assert.deepEqual(audit.items.filter(q=>q.review.includes(code)),[],code);
  const {counts,errors,flags}=rendered.inspect();
  assert.equal(counts.questions,bank.size);
  assert.deepEqual(errors,{});
  assert.equal(flags.nextAnswerInRecovery,undefined);
  assert.equal(flags.nextStemInExplanation,undefined);
  assert.ok(counts.formulaReplacements>=655&&counts.annotated>=95&&counts.tables>=207);
  assert.ok(rendered.risks({sid:'x',no:'9',stem:'?',choices:['A','B 답: 1'],answer:[1]}).includes('choice-boundary'));
  console.log('BANK_SCAN',JSON.stringify(counts));
});
test('The worker checks the reviewed file independently of the original bank and core',async()=>{
  const check=releaseGuard(async url=>url.includes('version.json')?Response.json({version:'v2',questionHash:'a'}):
    new Response(url.includes('content-core.js')?'core':'changed'),{questionHash:'a'},Buffer.from('core'),Buffer.from('local'));
  await assert.rejects(check(),/question-release/);
});
test('Decode the shipped pages in Chrome and inspect each mapped crop', {skip:!process.env.GITHUB_ACTIONS},()=>{
  const {execFileSync}=require('node:child_process');
  const result=execFileSync(process.execPath,['tools/audit-source-regions.cjs'],{cwd:root,encoding:'utf8',timeout:260000});
  const lines=result.split('\n');
  const totals=JSON.parse(lines.find(l=>l.startsWith('SOURCE_SCAN ')).slice(12));
  assert.equal(totals.items,bank.size);
  assert.equal(totals.missing,0);
  for(const line of lines)if(line)console.log(line.startsWith('SOURCE_SCAN ')?line:line.slice(0,270));
});
