const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../study-session.js');
test('merge full, partial and incremental records without crossing subjects',()=>{
  const r={progress:{an:{'pdf-0001':{ok:true}}},notes:{an:{1:'memo'},eye:{1:'order'}}};
  const original=r.progress.an['pdf-0001'];
  const first=S.merge(r,{notes:{an:{1:'memo'},eye:{1:'order2'}}});
  assert.deepEqual([...first.keys()],['eye:1']);
  assert.equal(first.get('eye:1').before.notes,'order');
  assert.equal(r.progress.an['pdf-0001'],original);
  const next=S.merge(r,{notes:{},changes:[{sid:'eye',no:'1',kind:'notes'}]});
  assert.deepEqual([...next.get('eye:1').kinds],['notes']);
  assert.deepEqual(r.notes,{an:{1:'memo'}});
  assert.equal(S.merge(r,{progress:{an:{'pdf-0001':{ok:true}}}}).size,0);
  S.merge(r,{changes:[]},true);
  assert.deepEqual(r,{progress:{},notes:{}});
});
test('retain the active question and update both neighbors after exclusions',()=>{
  const a={},b={},c={},d={};
  assert.deepEqual(S.retain([a,d],[a,b,c,d],b),[a,b,d]);
  assert.deepEqual(S.retain([],[a,b],b),[b]);
  assert.deepEqual(S.retain([b],[a,b,c],b),[b]);
});
test('ordinary notes do not invalidate the question route or counts',()=>{
  const kinds=new Set(['notes']);
  assert.deepEqual(S.impact(kinds,'all','',false),{list:false,stats:false,collections:false,badgeOnly:false});
  assert(S.impact(kinds,'saved','',true).list);
  assert(S.impact(kinds,'all','heart',false).list);
});
test('navigation can resume on an idle device and needs a choice during study',()=>{
  const tab=S.create(),map={app:{subject:'eye'}};
  assert.equal(tab.receive(map,{changed:true}),'restore');
  tab.engage();
  assert.equal(tab.receive(map,{changed:false}),'stay');
  assert.equal(tab.receive(map,{changed:true}),'offer');
  assert.equal(tab.deferred,map);
  assert.equal(tab.receive(map,{owner:true}),'restore');
  assert.equal(tab.active,false);
  assert.equal(tab.deferred,null);
});
