const test=require('node:test'),assert=require('node:assert/strict');
const {pack,unpack}=require('../sync-pages.js');
const {reset,korea,readStats}=require('../usage.js');
const sample=Array.from({length:1001},(_,i)=>({kind:i%2?'notes':'progress',sid:'eye',no:String(i),clock:i,op:'r'+i,
  payload:i%3===0?'null':i%2?JSON.stringify('개인 메모 '+i):'{"ok":false}'}));
test('old study data including tombstones round-trips, order independent',async()=>{
  const {index,pages}=await pack(sample,202);
  assert.equal(pages.length,11);
  const data=pages.map((body,part)=>({body,part,generation:index.digest}));
  assert.deepEqual(await unpack(index,data.slice().reverse()),{rows:sample,since:202});
  assert.equal(await unpack(index,data.slice(1)),null);
  assert.equal(await unpack({...index,since:209},data),null);
  assert.equal(await unpack(index,data.map((p,i)=>i?p:{...p,body:'[]'})),null);
  assert.equal(await pack(sample.concat(sample[0]),202),null);
  assert.equal(await pack(sample.slice(0,45),202),null);
});
test('automatic reset uses Pacific midnight including daylight savings, active users use Korean midnight',()=>{
  for(const [time,h] of [['2026-03-08T20:00Z',8],['2026-03-09T21:10Z',7],['2026-11-01T18:00Z',7],['2026-11-02T18:00Z',8]]){
    const midnight=reset(Date.parse(time));
    assert.equal(midnight,Date.parse(time.slice(0,10)+'T0'+h+':00Z'));
    assert.equal(korea(midnight),Date.parse(time.slice(0,10)+'T15:00Z')-86400000);
  }
});
test('admin metric totals consume every page, reject partial or too early data',async()=>{
  const now=Date.parse('2026-12-12T13:59:26Z');
  const stats=await readStats('demo',async p=>{
    const u=new URL(p,'https://example.test');
    assert.equal(u.searchParams.get('interval.startTime'),'2026-12-12T08:00:00.000Z');
    const token=u.searchParams.get('pageToken');
    return {nextPageToken:token?undefined:'next',timeSeries:[{points:[{value:{int64Value:token?'13':'123'}}]}]};
  },now);
  assert.equal(stats.reads,136);
  assert.equal(stats.writes,136);
  assert.equal(stats.deletes,136);
  await assert.rejects(readStats('demo',async()=>({executionErrors:['test']}),now));
  await assert.rejects(readStats('demo',async()=>({}),reset(now)+10000));
});
