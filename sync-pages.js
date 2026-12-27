/* Read-through cache for a new device. The original per-field documents are
   authoritative. Only complete server snapshots, never pending edits, are packed. */
(function(root){
  'use strict';
  const Core=root.DapchigiSyncCore || require('./sync-core.js');
  const encoder=new TextEncoder();
  const bytes=s=>encoder.encode(s).byteLength;
  const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
  const id=r=>Core.key(r.kind,r.sid,r.no);
  function safe(r){
    if(!Core.valid(r)||['constructor','__proto__','prototype'].includes(r.sid)||['constructor','__proto__','prototype'].includes(r.no))return false;
    try{JSON.parse(r.payload);return true;}catch{return false;}
  }
  async function pack(entries,since){
    if(entries.length<60 || !Number.isSafeInteger(since) || since<0)return null;
    const pages=[],seen=new Set();
    let chunk=[],size=2,total=0;
    const finish=()=>{if(chunk.length)pages.push('['+chunk.join(',')+']');chunk=[];size=2;};
    for(const r of entries){
      if(!safe(r)||seen.has(id(r)))return null;
      seen.add(id(r));
      const raw=JSON.stringify(r),n=bytes(raw)+1;
      // A large note can occupy its own page. Above these conservative
      // limits skip caching; a cold device can still read the original records.
      if(n>730000||(total+=n)>6500000)return null;
      if(chunk.length===100||size+n>730000)finish();
      chunk.push(raw);size+=n;
    }
    finish();
    if(pages.length>350)return null;
    const digest=await hash(JSON.stringify([since,pages]));
    return {pages,index:{version:1,since,count:entries.length,pages:pages.length,digest}};
  }
  function validIndex(i){
    return i?.version===1&&Number.isSafeInteger(i.since)&&i.since>=0&&Number.isInteger(i.pages)&&
      i.pages>0&&i.pages<=350&&Number.isInteger(i.count)&&i.count>=60&&i.count<=i.pages*100&&
      /^[0-9a-f]{64}$/.test(i.digest);
  }
  async function unpack(index,docs){
    if(!validIndex(index)||docs.length!==index.pages)return null;
    const pages=Array(index.pages);
    for(const d of docs){
      if(d.generation!==index.digest||typeof d.body!=='string'||!Number.isInteger(d.part)||
          d.part<0||d.part>=index.pages||pages[d.part]!==undefined)return null;
      pages[d.part]=d.body;
    }
    if(await hash(JSON.stringify([index.since,pages]))!==index.digest)return null;
    try{
      const rows=pages.flatMap(p=>JSON.parse(p));
      if(rows.length!==index.count||!rows.every(safe)||new Set(rows.map(id)).size!==rows.length)return null;
      return {rows,since:index.since};
    }catch{return null;}
  }
  const collection=(db,uid)=>db.collection('users').doc(uid).collection('studyCache');
  async function restore(db,uid,received=()=>{}){
    const ref=collection(db,uid);
    const meta=await ref.doc('index').get({source:'server'});
    received(Number(meta.exists));
    if(!meta.exists||meta.metadata.hasPendingWrites||!validIndex(meta.data()))return null;
    const index=meta.data();
    const pages=await ref.where('generation','==',index.digest).limit(index.pages).get({source:'server'});
    received(pages.docs.length);
    if(pages.metadata.hasPendingWrites||pages.metadata.fromCache)return null;
    return unpack(index,pages.docs.map(d=>d.data()));
  }
  async function publish(db,uid,entries,since,current){
    const result=await pack(entries,since);
    if(!result||!current())return;
    const {pages,index}=result,ref=collection(db,uid);
    // One atomic batch. Reuse page IDs to bound storage. The digest detects
    // a newer snapshot that arrived between the index and page reads.
    const batch=db.batch();
    pages.forEach((body,part)=>batch.set(ref.doc('p'+part),{body,part,generation:index.digest}));
    batch.set(ref.doc('index'),index);
    await batch.commit();
  }
  const api={pack,unpack,publish,restore};
  root.StudyPages=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
