const {test}=require('node:test'),assert=require('node:assert/strict'),G=require('../subject-groups.js');
test('Grouped laboratory medicine retains distinct storage IDs, cursors and completion',()=>{
 const raw=['an','lm2','lm3','lm4'].map(id=>({id,title:id,items:[{no:'pdf-0001',stem:id}]})),views=G.group(raw),lm=views.find(s=>s.id==='lm');
 assert.deepEqual(views.map(s=>s.id),['an','lm']);assert.equal(lm.items.length,3);
 assert.deepEqual(lm.items.map(q=>[q.sid,q.no]),['lm2','lm3','lm4'].map(sid=>[sid,'pdf-0001']));
 assert.deepEqual(lm.items.map(G.cursor),['lm2-pdf-0001','lm3-pdf-0001','lm4-pdf-0001']);
 assert.deepEqual(lm.items.map(G.number),['1','2','3']);
 assert.equal(G.find(views,'lm3','pdf-0001').stem,'lm3');assert.equal(G.find(views,'lm','lm4-pdf-0001').stem,'lm4');assert.equal(G.find(views,'lm','pdf-0001'),undefined);
 assert.equal(G.completion(lm,{lm2:{'pdf-0001':{ok:true}},lm4:{'pdf-0001':{ok:false}}}).solved,2);
 assert.equal(raw.length,4);assert.equal(raw[1].id,'lm2');
});
