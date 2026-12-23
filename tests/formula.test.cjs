'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../content-core.js');
require('../formula-data.js');
const M=require('../formula.js'),bank=require('../tools/review-worker/start.cjs').load();

test('all source edits are unique, reversible by omission, and render with the bundled engine',()=>{
  let edits=0,fields=0,count=0,units=0,total=0;
  const keys=new Set();
  for(const [key,q] of bank){
    const before=JSON.stringify([q.stem,q.choices,q.answer,q.sourceTables]);
    for(const [name,s] of [['stem',q.stem],['explanation',C.explanationOf(q)],...q.choices.map((v,i)=>['choice:'+i,v])]){
      if(!s)continue;
      total++;
      const value=M.restore(q,name,s);
      if(value!==s){
        keys.add(key);fields++;
        let end=0;
        for(const row of M.changes(key,name,s)){
          assert.ok(row.start>=end,key+' overlap');end=row.end;edits++;
        }
        assert.equal(M.restore(key,name,value),value,key+' reapplication');
        assert.equal(M.validate(value),'',key+' '+name);
        count+=M.tokens(value).length;
      }
      if(M.plain(value)!==value)units++;
    }
    assert.equal(JSON.stringify([q.stem,q.choices,q.answer,q.sourceTables]),before);
  }
  assert.equal(edits,SCHFormulaData.length);
  console.log('Formula audit',JSON.stringify({items:bank.size,total,fields,edits,questions:keys.size,count,units}));
});
test('Korean fractions preserve the source numerator, denominator, multiplier and later corrections',()=>{
  const q=bank.get('pm~871'),source=C.explanationOf(q),value=M.restore(q,'explanation',source);
  const rows=M.tokens(value);
  assert.equal(rows.length,4);
  for(const [i,name] of ['감염력','병원성','독력','치명률'].entries()){
    assert.ok(rows[i].display&&rows[i].tex.includes(name)&&rows[i].tex.includes('\\frac')&&rows[i].tex.includes('\\times100'));
  }
  assert.ok(rows[0].tex.indexOf('감수성 있는 전체 대상자 수')>rows[0].tex.indexOf('불현성 감염'));
  assert.equal(M.restore(q,'explanation','수정한 해설'),'수정한 해설');
  assert.equal(M.restore('pm~872','explanation',source),source);
  assert.equal(M.restore('pm~871','stem',source),source);
  assert.equal(M.plain('15 cm2 · /mm3 · mRNA · M2 · 12m25'),'15 cm² · /mm³ · mRNA · M2 · 12m25');
});
test('token boundaries, safety and plain-text correction round trip',()=>{
  const tex='단위 $x_1$와 $$a^2$$, \\(P(A | B)\\) / \\[x / y\\]';
  assert.deepEqual(M.tokens(tex).map(t=>t.display),[false,true,false,true]);
  assert.equal(M.split(tex,' / ').length,2);
  assert.equal(M.split(tex,' | ').length,1);
  assert.equal(M.tokens('비용 $50, 약 $75 · 10/20 · 15%').length,0);
  for(const bad of ['\\[','$$\\frac{a}$$','$\\href{https://example.org}{x}$','\\(\\includegraphics{x}\\)','\\(\\def\\x{1}\\x\\)'])
    assert.ok(M.validate(bad),bad);
  assert.ok(M.validate('$x^2'));
  assert.equal(M.validate(tex),'');
  const d=C.normalize({explanation:tex,stem:tex,choices:['$x_1$','$x_2$'],answers:[2],answerMode:'replace',reason:'수식 편집',references:[]},2);
  assert.equal(d.stem,tex);assert.equal(d.explanation,tex);assert.deepEqual(d.choices,['$x_1$','$x_2$']);
});
test('annotated crops match a specific original instance and stay on a public source page',()=>{
  const seen=new Set();
  for(const {key,side,index,src,region:r} of SCHPageArtwork){
    const q=bank.get(key),id=key+'|'+side+'|'+src;
    assert.ok(q&&['q','a'].includes(side)&&!seen.has(id),id);seen.add(id);
    assert.equal(q[side==='a'?'images_a':'images'][index],src,id);
    assert.equal(global.DAPCHIGI.sourceDocuments[q.sourceDocument].pages[r.page-1],r.src,id);
    const [x,y,b,d]=r.rect;
    assert.ok(x>=0&&y>=0&&b>x&&d>y&&b<=r.size[0]&&d<=r.size[1],id);
    const pages=side==='a'?q.sourceAnswerPages:q.sourcePages;
    const page=pages?.find(v=>v.src===r.src);
    if(page?.rect)assert.ok(r.rect.every((v,i)=>{
      const delta=v*page.size[i%2]/r.size[i%2]-page.rect[i];
      return i<2?delta>=-1:delta<=1;
    }),id+' outside source');
  }
  const pair=SCHPageArtwork.filter(v=>v.src==='assets/img/pm/p0879_1.jpeg');
  assert.ok(pair.some(v=>v.key==='pm~879'&&v.region.page===8));
  assert.ok(pair.some(v=>v.key==='pm~880'&&v.region.page===9));
});
