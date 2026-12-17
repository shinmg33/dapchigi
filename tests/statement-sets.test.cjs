const {test}=require('node:test');
const assert=require('node:assert/strict');
global.window={};
require('../data.js');
require('../study-tools.js');
const bank=window.DAPCHIGI;
const {statementBlocks}=window.SCHStudyTools;
const qs=new Map(bank.subjects.flatMap(s=>s.items.map(q=>[s.id+':'+q.no,q])));
const layouts=new Map([...qs].map(([key,q])=>[key,statementBlocks(q.stem,key)]).filter(([,b])=>b));

test('statement sets preserve all text used for existing highlight offsets',()=>{
  assert.ok(layouts.size>=182);
  for(const [key,parts] of layouts){
    const raw=parts.map(part=>{
      if(part.plain!==undefined)return part.plain;
      return (part.caption||'')+part.rows.map(r=>{
        assert.ok(r.body.trim(),key);
        return (r.lead||'')+(r.marker||'')+r.body;
      }).join('');
    }).join('');
    assert.equal(raw.replaceAll(' / ',''),qs.get(key).stem.replaceAll(' / ',''),key);
  }
});
test('separate prompt, paired columns and different labeling styles',()=>{
  const labels=k=>layouts.get(k).filter(p=>p.rows).map(p=>p.rows.map(r=>r.label).join(''));
  for(const key of ['ob:115','an:pdf-0240'])assert.deepEqual(labels(key),['ㄱㄴㄷㄹㅁ']);
  assert.deepEqual(labels('uro:163'),['가나다라','ABCD']);
  assert.deepEqual(labels('os:pdf-0004'),['가나다라']);
  assert.deepEqual(labels('rm:99-3'),['1234']);
  assert.deepEqual(labels('em:566'),['가나다라마']);
  assert.deepEqual(labels('ob:485'),['가나다라']);
  assert.match(layouts.get('pm:107').at(-1).plain,/질환은\?$/);
});
test('keep ordinary prompts, figures, blanks, clinical values and tables intact',()=>{
  for(const key of ['ob:83-1','pm:979','ns:209','pm:955','pm:29']){
    assert.ok(qs.has(key));
    assert.equal(layouts.has(key),false,key);
  }
  assert.equal(statementBlocks('1. 검사 2. 진단 3. 치료'),null);
  assert.equal(statementBlocks('ㄱ. A | ㄴ. B | ㄷ. C'),null);
});
