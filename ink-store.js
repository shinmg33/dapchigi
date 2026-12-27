/* Keep large pen paths out of the small localStorage study journal.
   One private document per sheet. A cleared page is a timestamped tombstone. */
(() => {
  'use strict';
  const api=window.SCHContent, records=new Map();
  const identifier=q=>q.sid+'~'+q.no;
  const account=()=>api.state.user?.uid||'guest';
  const changed=(id='',status='',local=false)=>window.dispatchEvent(new CustomEvent('sch:ink',{detail:{id,status,local}}));
  let owner,ready,stop,waiting,session=0,online=false,cursor=null,watchId=0,retry;
  const database=new Promise((resolve,reject)=>{
    const req=indexedDB.open('sch-notebooks',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('sheets',{keyPath:['owner','id']}).createIndex('owner','owner');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  async function transact(write,fn){
    const db=await database;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('sheets',write?'readwrite':'readonly');
      const result=fn(tx.objectStore('sheets'));
      tx.oncomplete=()=>resolve(result?.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  const put=row=>transact(true,s=>s.put(row));
  const readAll=user=>transact(false,s=>s.index('owner').getAll(user));
  const newer=(a,b)=>!b||a.clock>b.clock||(a.clock===b.clock&&a.op>b.op);
  function status(row){
    if(!row)return '자동 저장';
    if(row.failed)return '저장 실패 · 이미지로 저장하세요';
    if(owner==='guest')return '기기에 저장됨';
    if(row.body.length>800000)return '기기에 저장됨 · 동기화 용량 초과';
    return row.dirty?'기기에 저장됨 · 동기화 대기':'동기화됨';
  }
  function schedule(){
    clearTimeout(waiting);
    if(online)waiting=setTimeout(flush,1500);
  }
  async function flush(){
    if(!online||owner==='guest'||!navigator.onLine||account()!==owner)return;
    const run=session;
    for(const row of records.values()){
      if(run!==session)return;
      if(!row.dirty||row.sending||row.body.length>800000)continue;
      const {id,clock,op,body}=row;
      row.sending=true;
      try{
        await api.db.doc('users/'+owner+'/handwriting/'+id).set({clock,op,body,syncedAt:firebase.firestore.FieldValue.serverTimestamp()});
        if(run!==session||row!==records.get(id))continue;
        row.dirty=false;row.failed=false;row.sending=false;
        await put(row);changed(id,status(row));
      }catch(e){
        if(run===session){
          changed(id,'동기화 보류 · 연결을 확인하세요');
          if(e.code==='resource-exhausted')window.dispatchEvent(new Event('sch:quota'));
          if(e.code!=='permission-denied'){clearTimeout(retry);retry=setTimeout(schedule,60000);return;}
        }
      }
      finally{row.sending=false;}
    }
  }
  async function load(user,run){
    let rows=[];
    try{
      rows=await readAll(user);
      if(user!=='guest'&&!localStorage.getItem('sch.ink.guestAdopted')){
        const guest=await readAll('guest');
        if(run!==session)return;
        const moved=guest.filter(g=>g.body&&!rows.some(r=>r.id===g.id)).map(g=>({...g,owner:user,dirty:true}));
        await transact(true,s=>{for(const r of moved){s.put(r);s.delete(['guest',r.id]);}});
        rows.push(...moved);localStorage.setItem('sch.ink.guestAdopted','1');
      }
    }catch{/* Still allow drawing and exporting if browser storage is blocked. */}
    if(run!==session)return;
    for(const r of rows){
      if(r.id==='@cursor'){cursor=r.time;continue;}
      r.sending=false;records.set(r.id,r);
    }
    changed();
    watch();
  }
  function watch(full=false){
    if(owner==='guest'||!api.db||account()!==owner)return;
    const seq=++watchId,user=owner,ref=api.db.collection('users/'+user+'/handwriting');
    clearTimeout(retry);stop?.();online=false;
    const delta=!full&&Number.isSafeInteger(cursor)&&cursor>=0;
    const query=delta?ref.where('syncedAt','>=',firebase.firestore.Timestamp.fromMillis(cursor)):ref;
    let first=true;
    stop=query.onSnapshot({includeMetadataChanges:true},async snap=>{
      if(seq!==watchId||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
      const initial=first,updates=[];first=false;
      let high=cursor||0;
      for(const d of initial?snap.docs:snap.docChanges().filter(c=>c.type!=='removed').map(c=>c.doc)){
        const {id}=d,{syncedAt,...data}=d.data(),old=records.get(id);
        high=Math.max(high,Math.floor(syncedAt?.toMillis?.()||0));
        if(!newer(data,old))continue;
        const row={owner:user,id,...data,dirty:false};
        records.set(id,row);updates.push(row);
      }
      if(updates.length)changed();
      // Persist the position in the same IndexedDB transaction as the sheets.
      if(updates.length||high!==cursor){
        try{
          await transact(true,s=>{
            for(const row of updates)if(records.get(row.id)===row)s.put(row);
            s.put({owner:user,id:'@cursor',time:high});
          });
          if(seq!==watchId)return;
          cursor=Math.max(cursor||0,high);
          if(!delta&&initial&&snap.size>0){watch();return;}
        }catch{if(seq!==watchId)return;}
      }
      online=true;schedule();
    },e=>{
      if(seq!==watchId)return;
      stop=null;online=false;changed('','동기화 보류');
      if(e.code==='resource-exhausted')window.dispatchEvent(new Event('sch:quota'));
      if(e.code!=='permission-denied')retry=setTimeout(()=>watch(),180000);
    });
  }
  function switchAccount(){
    const next=account();if(next===owner)return;
    owner=next;online=false;++session;++watchId;clearTimeout(retry);cursor=null;stop?.();stop=null;records.clear();
    ready=load(owner,session);changed('','account');
  }
  window.addEventListener('sch:content-state',switchAccount);
  window.addEventListener('online',schedule);
  window.addEventListener('sch:sync-paused',()=>{
    if([...records.values()].some(r=>r.dirty||r.sending))return;
    ++watchId;stop?.();stop=null;online=false;clearTimeout(retry);
  });
  window.addEventListener('sch:sync-ready',async()=>{await ready;if(!stop&&owner!=='guest')watch();});
  window.addEventListener('focus',schedule);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  switchAccount();
  window.SCHInkStore={
    has:q=>!!records.get(identifier(q))?.body,
    status:q=>status(records.get(identifier(q))),
    async read(q){await ready;return records.get(identifier(q));},
    async save(q,body){
      const id=identifier(q),old=records.get(id);
      const row={owner,id,body,clock:Math.max(Date.now(),(old?.clock||0)+1),op:crypto.randomUUID(),dirty:true};
      records.set(id,row);
      const refresh=!!old?.body!==!!body;
      try{await put(row);}catch{row.failed=true;}
      if(records.get(id)!==row)return;
      changed(id,status(row));if(refresh)changed('','',true);schedule();
    },
    async sync(full){const run=session;await ready;if(run===session)watch(full);},
    flush,
  };
})();
