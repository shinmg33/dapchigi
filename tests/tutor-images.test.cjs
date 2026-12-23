'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../content-core.js');
const bank=require('../tools/review-worker/start.cjs').load();
require('../formula-data.js');
require('../formula.js');
global.SCHContentCore=C;
global.SCHContent={originals:bank};
// Reuse the app's annotated image lookup. No DOM or remote credentials.
global.window=global;
require('../figure-editor.js');
delete global.window;
const {collect,sources,encode,preview,bounds}=require('../tutor-images.js');
const regular=q=>collect(q,{solution:true});

test('the same embedded JPEG uses the marked PDF region of the active question only',()=>{
  const a=bank.get('pm~879'), b=bank.get('pm~880');
  assert.deepEqual(collect(a),[]);
  assert.deepEqual(collect(b),[]);
  assert.equal(regular(a).length,1);
  assert.equal(regular(a)[0].src,'assets/sources/pm-11/p0008.webp');
  assert.equal(regular(b)[1].src,'assets/sources/pm-11/p0009.webp');
  assert.notDeepEqual(regular(a)[0].rect,regular(b)[1].rect);
  assert.equal(regular(bank.get('derm~261')).length,2);
  assert.equal(collect(bank.get('pedi~632')).filter(d=>d.label.includes('보기')).length,5);
  assert.match(collect(bank.get('em~162'))[0].label,/공통/);
  assert.equal(collect(bank.get('pm~788')).filter(d=>d.label.includes('표')).length,2);
});

test('a saved crop replaces the original, and hidden, combined or unsafe media stay out',()=>{
  const q=bank.get('ob~207');
  assert.equal(collect(q)[0].src,q.sourcePages[0].src);
  const updated={...q,adminCorrection:{figure:[109,2000,4100,8000,6100],answerFigure:[109,1000,7700,7000,8200]}};
  assert.equal(regular(updated).length,2);
  assert.equal(collect(updated).length,1);
  assert.deepEqual(collect(updated)[0].rect,C.figurePage(q,updated.adminCorrection.figure).rect);
  const answerAsQuestion={...q,adminCorrection:{figure:[109,1000,7700,7000,8200]}};
  assert.deepEqual(collect(answerAsQuestion),[]);
  assert.deepEqual(collect({...q,adminCorrection:{figure:[109,0,0,10000,10000]}}),[]);
  const hidden={...q,adminCorrection:{figure:['hidden'],answerFigure:['hidden']}};
  assert.deepEqual(regular(hidden),[]);
  assert.deepEqual(sources(hidden),[]);
  for(const key of ['sourceCombined','sourcePageFallback','questionSourceAfterAnswer']){
    assert.deepEqual(collect({...q,[key]:true}),[]);
    assert.deepEqual(sources({...q,[key]:true}),[]);
  }
  const paths=['assets/img/pm/shared.webp','assets/img/pm/hidden.jpg'];
  const item={sid:'pm',no:'synthetic',images:paths,images_a:paths,sourceImages:paths};
  assert.deepEqual(collect(item),[]);
  assert.equal(regular(item).length,2);
  const unsafe=['https://example.org/a.jpg','data:image/png;base64,','assets/img/../a.jpg',
    'assets/sources/pm/p0002.webp','assets/img/a.svg','assets/img/a.jpg?key=test'];
  assert.deepEqual(regular({...item,images:unsafe,images_a:[]}),[]);
});

test('question-only output and optional source crops are separated throughout the bank',()=>{
  let figures=0,sourceCount=0;
  for(const [key,q] of bank){
    const auto=collect(q),normal=regular(q),optional=sources(q);
    if(normal.length)figures++;
    if(optional.length)sourceCount++;
    if(q.sourceCombined||q.questionSourceAfterAnswer||q.sourcePageFallback){
      assert.equal(auto.length+optional.length,0,key);
    }
    for(const d of auto){
      assert.equal(d.side,'question',key);
      assert.ok(!q.images_a?.includes(d.src)&&!q.sourceAnswerImages?.includes(d.src),key);
      assert.ok(!q.sourceImages?.includes(d.src),key);
    }
    assert.equal(normal.length,new Set(normal.map(d=>JSON.stringify([d.src,d.rect,d.size]))).size,key);
    for(const d of [...normal,...optional]){
      assert.match(d.src,/^assets\/(img|sources)\//,key);
      if(!d.src.startsWith('assets/sources/'))continue;
      assert.ok(d.rect?.length===4&&d.size?.length===2,key);
      const [x,y,w,h]=bounds(d,1800,2400);
      assert.ok(x>=0&&y>=0&&x+w<=1800&&y+h<=2400&&(w<1800||h<2400),key);
    }
    for(const d of optional){
      const segments=d.side==='question'?q.sourcePages:q.sourceAnswerPages;
      assert.ok(segments.some(r=>r.src===d.src&&r.rect?.join()===d.rect.join()),key);
    }
  }
  assert.ok(bank.size>=9600&&figures>3000&&sourceCount>7000);
  const q=bank.get('pm~879'),choice=sources(q);
  assert.deepEqual(choice.map(d=>d.side),['question','answer']);
  assert.ok(choice[0].rect[3]<=choice[1].rect[1]);
  const other={...q,no:'unrelated'};
  assert.equal(sources(other).length,0);
});

test('encoding rejects unsafe data, respects cancellation and never sends a local filename',async t=>{
  await assert.rejects(encode({src:'https://example.org/secret.jpg'}),/첨부/);
  await assert.rejects(encode({src:'assets/sources/pm/page.webp'}),/첨부/);
  await assert.rejects(encode(new File(['<svg/>'],'image.jpg',{type:'image/jpeg'})),/JPG/);
  await assert.rejects(preview({}, {signal:AbortSignal.abort()}),{name:'AbortError'});
  const calls=[];
  global.createImageBitmap=async()=>({width:2400,height:1200,close(){}});
  global.document={createElement:()=>({
    getContext(){return {drawImage(...args){calls.push(args.slice(1))},fillRect(){}};},
    toDataURL(){return 'data:image/jpeg;base64,encoded';}
  })};
  global.location={href:'https://example.org/dapchigi/',origin:'https://example.org'};
  global.SCHAssets={path:src=>src.startsWith('assets/img/')?'/dapchigi-media/'+src:src};
  const image=new File([new Uint8Array([255,216,255,0])],'private-name.jpg',{type:'image/jpeg'});
  const urls=[];
  t.mock.method(global,'fetch',async (url,options)=>{
    urls.push(url.href);
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
    return {ok:true,blob:()=>image};
  });
  t.after(()=>{for(const k of ['createImageBitmap','document','location','SCHAssets'])delete global[k]});
  assert.deepEqual(await encode(image),{data:'encoded',mimeType:'image/jpeg',label:'첨부 이미지'});
  assert.deepEqual(calls.pop(),[0,0,1600,800]);
  assert.equal(await preview(image),'data:image/jpeg;base64,encoded');
  assert.deepEqual(calls.pop(),[0,0,240,120]);
  assert.equal(urls.length,0);
  const d={src:'assets/sources/pm/p0002.webp',rect:[100,100,300,200],size:[400,400],label:'문제 그림'};
  await encode(d);
  assert.deepEqual(calls.shift(),[600,300,1200,300,0,0,1200,300]);
  assert.deepEqual(calls.shift(),[0,0,1200,300]);
  await encode({src:'assets/img/pedi/1.jpg',label:'보기'});
  assert.deepEqual(urls,['https://example.org/dapchigi/assets/sources/pm/p0002.webp',
    'https://example.org/dapchigi-media/assets/img/pedi/1.jpg']);
});
