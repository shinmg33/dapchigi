(() => {
  'use strict';
  const {Journal, KINDS, newer, resolveProgress, note} = window.DapchigiSyncCore;
  const Preferences = window.DapchigiPreferences;
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const keys = Object.fromEntries(KINDS.map(k => [k, `dapchigi.${k}.v1`]));
  let owner = localStorage.getItem('dapchigi.sync.owner') || 'guest';
  const device = localStorage.getItem('dapchigi.sync.device') || crypto.randomUUID();
  localStorage.setItem('dapchigi.sync.device', device);
  const journalKey = who => `dapchigi.sync.journal.${who}`;
  let journal = new Journal(read(journalKey(owner), {}), device);
  const firstMigration = !Object.keys(journal.entries).length;
  for (const kind of KINDS) {
    if(kind==='preferences') {
      const hasPreferences=Object.values(journal.entries).some(e=>e.kind===kind);
      // Existing devices seed at clock zero: actual remote choices win over defaults.
      const initial=read(keys[kind],null)||Preferences.fromLegacy(read('dapchigi.prefs.v1',{}));
      journal.capture(kind,Preferences.clean(initial),!hasPreferences);
      localStorage.setItem(keys[kind],JSON.stringify(journal.maps()[kind]));
    } else journal.capture(kind, read(keys[kind], {}), firstMigration);
  }
  let user = null, db, auth, stop, flushing = false, timer, generation = 0;
  let connected=false,retry,monitor,revision=0,failures=0,reason='',quotaUntil=0;
  const checkpoint=()=> 'dapchigi.sync.checkpoint.'+owner;
  let lastFull=0, checking=false;
  let pauseTimer,positionAt=0;
  const $ = id => document.getElementById(id);
  const status = text => { $('syncStatus').textContent = text; };
  const metrics={cacheChecks:0,cacheHits:0,cacheDocuments:0,queries:0,transactionReads:0,writeAttempts:0,sessions:[]};
  const persist = () => {
    localStorage.setItem(journalKey(owner), JSON.stringify(journal.serialize()));
    if($('recoverNotes'))$('recoverNotes').hidden=!journal.recovery.length;
  };
  $('recoverNotes')?.addEventListener('click',()=>{
    const rows=journal.recovery;
    const index=Number(prompt('이 기기에 보관된 메모 중 복구할 번호를 입력하세요.\n'+rows.map((r,i)=>
      (i+1)+'. '+r.sid+' '+r.no+(r.kind==='ainotes'?' · AI':'')+' · '+String(JSON.parse(r.payload)).slice(0,45)).join('\n')))-1;
    const row=rows[index];
    if(!row||!confirm('지금 메모를 복구 목록에 남기고 이 내용으로 바꿀까요?\n'+String(JSON.parse(row.payload)).slice(0,500)))return;
    const maps=journal.maps()[row.kind],previous=journal.entries[window.DapchigiSyncCore.key(row.kind,row.sid,row.no)];
    (maps[row.sid]??={})[row.no]=JSON.parse(row.payload);
    rows.splice(index,1);
    if(previous&&previous.payload!=='null'&&previous.payload!==row.payload)rows.unshift(previous);
    journal.capture(row.kind,maps);persist();apply();schedule();
  });
  persist();
  function apply(changes,restore=false) {
    const maps = journal.maps();
    for (const kind of KINDS) localStorage.setItem(keys[kind], JSON.stringify(maps[kind]));
    window.dispatchEvent(new CustomEvent('dapchigi:remote', {detail: {...maps,changes,restore}}));
  }
  function capture(kind, map) {
    try { journal.capture(kind, map); persist(); schedule(); }
    catch (error) { status(`기기 저장 완료 · 동기화 보류: ${error.message}`); }
  }
  window.DAPCHIGI_SYNC = {capture,metrics, capturePreferences(changes, positions) {
    const next=Preferences.patch(journal.maps().preferences,changes,positions);
    localStorage.setItem(keys.preferences,JSON.stringify(next));
    capture('preferences',next);
  }};
  $('exportStudy').addEventListener('click', () => {
    const body = JSON.stringify({format: 'dapchigi-study-v1', exportedAt: new Date().toISOString(), study: journal.maps()}, null, 2);
    const url = URL.createObjectURL(new Blob([body], {type: 'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = `SCH library-학습기록-${new Date().toISOString().slice(0,10)}.json`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('importStudy').addEventListener('click', () => $('studyFile').click());
  $('studyFile').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('기록 파일이 너무 큽니다.');
      const backup = JSON.parse(await file.text());
      if (backup.format !== 'dapchigi-study-v1' || !backup.study) throw new Error('SCH library에서 내보낸 기록 파일을 선택해 주세요.');
      const maps = journal.maps(), allowed = new Map(window.DAPCHIGI.subjects.map(s => [s.id, new Set(s.items.map(i => String(i.no)))]));
      let count = 0;
      for (const kind of KINDS) {
        if(kind==='preferences') {
          const imported=Preferences.clean(backup.study.preferences);
          for(const [sid,items]of Object.entries(imported))for(const [name,value]of Object.entries(items)) {
            if(sid==='position'&&!window.SCHSubjects.find(window.SCHSubjects.subjects,name,value))continue;
            if(sid==='app'&&name==='subject'&&!window.SCHSubjects.subjects.some(s=>s.id===window.SCHSubjects.viewId(value)))continue;
            (maps.preferences[sid]??={})[name]=value;count++;
          }
          continue;
        }
        for (const [sid, items] of Object.entries(backup.study[kind] || {})) {
          if (!allowed.has(sid)) continue;
          for (const [no, value] of Object.entries(items || {})) {
            if (!allowed.get(sid).has(no)) continue;
            const validValue = kind === 'progress' ? value && typeof value.ok === 'boolean' && Array.isArray(value.picked) && value.picked.every(n => Number.isInteger(n) && n >= 1 && n <= 10) && ['attempts','wrongCount','lastAttemptAt'].every(k => value[k] === undefined || (Number.isSafeInteger(value[k]) && value[k] >= 0)) && (value.excludeWrong === undefined || typeof value.excludeWrong === 'boolean')
              : kind === 'bookmarks' ? value === true
              : kind === 'highlights' ? Array.isArray(value) && value.every(h => h && /^(stem|ch-[0-9]+|revised-stem|revised-ch-[0-9]+|learner-stem|learner-ch-[0-9]+|learner-explain|explain|exp|source-explain|revised-explain|recovered-explain|question-explain)$/.test(h.zone) && Number.isInteger(h.start) && Number.isInteger(h.end) && h.start >= 0 && h.end > h.start && ['yellow','green','pink'].includes(h.color || 'yellow')) : typeof value === 'string';
            if (!validValue) throw new Error('기록 형식이 올바르지 않습니다.');
            (maps[kind][sid] ??= {})[no] = value; count++;
          }
        }
      }
      if (!count) throw new Error('가져올 학습 기록이 없습니다.');
      if (!confirm(`${count}개의 기록을 가져옵니다. 같은 문항의 기록은 가져온 값으로 바뀝니다. 계속할까요?`)) return;
      const candidate = new Journal(JSON.parse(JSON.stringify(journal.serialize())), device);
      for (const kind of KINDS) candidate.capture(kind, maps[kind]);
      localStorage.setItem(journalKey(owner) + '.before-import', JSON.stringify(journal.serialize()));
      journal = candidate; persist(); apply(undefined,true); schedule();
    } catch (error) { status(`가져오기 실패 · ${error.message}`); }
    finally { event.target.value = ''; }
  });
  function schedule() {
    clearTimeout(timer);
    if (!user) { status('이 기기에 저장 중 · 로그인하면 기록과 학습 조건이 연결됩니다'); return; }
    if (!navigator.onLine) { status('오프라인 · 연결되면 기록과 학습 조건을 전송합니다'); return; }
    const pending=journal.dirty.size;
    if(reason||!connected){
      status((reason||'서버 연결 확인 중…')+(pending?' · 전송 대기 '+pending+'건':''));
      return;
    }
    status(pending ? '학습 동기화 중… '+pending+'건' : '모든 변경사항 동기화됨');
    if (pending&&!flushing) {
      const positionsOnly=[...journal.dirty].every(id=>id.startsWith('preferences~position~'));
      const delay=positionsOnly ? Math.max(600,Math.min(2400,positionAt+10000-Date.now())) : 600;
      timer = setTimeout(flush, delay);
    }
  }
  function reconnect(error){
    ++revision;stop?.();stop=null;checking=false;
    connected=false;
    clearTimeout(monitor);clearTimeout(retry);
    if(!user)return;
    const quota=error?.code==='resource-exhausted'||/quota exceeded/i.test(error?.message||'');
    if(quota)quotaUntil=Date.now()+180000;
    reason=quota?'서버 사용량 한도 도달 · 자동 재시도 예정':
      error?.code==='permission-denied'?'계정 동기화 권한을 확인해 주세요':
      error?.name==='QuotaExceededError'?'기기 저장 공간 부족 · 기록을 내보내 주세요':'서버 응답 대기 · 자동 재시도 예정';
    schedule();
    const wait=quota?180000:Math.min(120000,4000*2**Math.min(5,failures++));
    retry=setTimeout(()=>{if(navigator.onLine&&user)listen();},wait);
  }
  // A checkpoint is saved only after a complete server snapshot has been
  // merged locally. Server time includes late uploads from offline devices.
  async function listen(full=false,session=null){
    if(!user||!db)return;
    clearTimeout(retry);clearTimeout(monitor);
    stop?.();stop=null;
    const reconnecting=!!(failures||reason);
    const seq=++revision;
    connected=false;checking=true;reason='';schedule();
    const uid=user.uid,records=db.collection('users').doc(uid).collection('records');
    let since=full?null:read(checkpoint(),null),base=null;
    session??={start:Date.now(),mode:full?'full':reconnecting?'reconnect':since===null?'cold':'warm',documents:0,queries:0};
    if(!full&&(!Number.isSafeInteger(since)||since<0||!Object.keys(journal.entries).length)){
      since=null;
      metrics.cacheChecks++;
      try { base=await StudyPages.restore(db,uid,n=>metrics.cacheDocuments+=n); }
      catch(e){
        if(seq!==revision)return;
        if(e.code==='resource-exhausted')return reconnect(e);
        // A missing or unreadable cache must never block normal synchronization.
      }
      if(seq!==revision||user?.uid!==uid)return;
      if(base){metrics.cacheHits++;since=base.since;}
    }
    const incremental=Number.isSafeInteger(since)&&since>=0;
    const query=incremental?records.where('syncedAt','>=',firebase.firestore.Timestamp.fromMillis(since)):records;
    let initial=true;
    metrics.queries++;session.queries++;
    monitor=setTimeout(async()=>{
      if(seq!==revision||connected)return;
      // The realtime SDK may retry a throttled stream without forwarding 429.
      // Only probe public revision metadata after a long production timeout.
      let error;
      if(navigator.onLine&&location.hostname==='shinmg33.github.io'&&window.DAPCHIGI_CLOUD?.projectId==='dapchigi-shinmg33'){
        try{
          const result=await fetch('https://firestore.googleapis.com/v1/projects/dapchigi-shinmg33/databases/(default)/documents/corrections?pageSize=1&mask.fieldPaths=revision',
            {cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)});
          if(result.status===429)error={code:'resource-exhausted'};
        }catch{}
      }
      if(seq===revision&&!connected)reconnect(error);
    },15000);
    stop=query.onSnapshot({includeMetadataChanges:true},snapshot=>{
      if(seq!==revision||snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
      const first=initial;initial=false;
      const changes=[];
      let changed=false, high=first&&base?base.since:0;
      const docs=first?snapshot.docs:snapshot.docChanges().filter(c=>c.type!=='removed').map(c=>c.doc);
      if(first)session.documents+=docs.length;
      // Apply deltas over a verified snapshot before merging with this device.
      // A locally pending change is never copied into the shared cache.
      const complete=first&&(!incremental||base)?new Map():null;
      if(first&&base)for(const r of base.rows)complete.set(window.DapchigiSyncCore.key(r.kind,r.sid,r.no),r);
      for(const d of docs){
        const {syncedAt,...entry}=d.data();
        high=Math.max(high,Math.floor(syncedAt?.toMillis?.()||0));
        if(complete)complete.set(d.id,entry);
        else mergeEntry(d.id,entry);
      }
      if(complete)for(const [id,entry] of complete)mergeEntry(id,entry);
      function mergeEntry(id,entry){
        if(journal.merge(entry)){changed=true;changes.push({kind:entry.kind,sid:entry.sid,no:entry.no});}
        if(journal.dirty.has(id)&&journal.entries[id]?.op===entry.op){
          journal.acknowledge(id,entry.op);changed=true;
        }
      }
      try{
        if(changed){persist();apply(changes);}
        if(first||high>0)localStorage.setItem(checkpoint(),JSON.stringify(Math.max(high,read(checkpoint(),0))));
      }catch(e){reconnect(e);return;}
      if(complete&&complete.size>=60&&(!base||docs.length>=100)){
        StudyPages.publish(db,uid,[...complete.values()],high,()=>user?.uid===uid).catch(()=>{
          // Optional acceleration only. The authoritative records are untouched.
        });
      }
      base=null;
      if(first&&!incremental)lastFull=Date.now();
      // Do not leave a large initial query attached. A reconnect of that
      // listener could otherwise download the entire history again.
      if((!incremental&&Object.keys(journal.entries).length)||
         (snapshot.size>=100&&high>since)){
        listen(false,session);return;
      }
      connected=true;checking=false;reason='';quotaUntil=0;failures=0;
      clearTimeout(monitor);clearTimeout(retry);
      if(first){
        metrics.sessions.push({mode:session.mode,ms:Date.now()-session.start,documents:session.documents,requeries:session.queries-1});
        if(metrics.sessions.length>30)metrics.sessions.shift();
        window.dispatchEvent(new Event('sch:sync-ready'));
      }
      schedule();
    },error=>{if(seq===revision)reconnect(error);});
  }
  const serverRecord=entry=>({...entry,syncedAt:firebase.firestore.FieldValue.serverTimestamp()});
  // Read counters and notes before the commit so even a later local clock
  // cannot overwrite a concurrent attempt or a note we have never seen.
  async function commitGroup(group,all,active){
    return db.runTransaction(async tx=>{
      const reads=await Promise.all(group.map(({ref,entry})=>{
        if(!all&&entry.clock&&entry.kind!=='progress'&&!note(entry.kind))return null;
        metrics.transactionReads++;
        return tx.get(ref);
      }));
      if(active!==journal)throw Error('account changed');
      return reads.map((snap,i)=>{
        const {ref,entry}=group[i];
        let selected=entry;
        if(snap?.exists){
          const {syncedAt,...remote}=snap.data();
          if(active.preserve(entry,remote))persist();
          selected=!entry.clock?remote:entry.kind==='progress'?resolveProgress(entry,remote):
            newer(entry,remote)?entry:remote;
          if(selected===remote)return remote;
        }
        metrics.writeAttempts++;
        tx.set(ref,serverRecord(selected));
        return selected;
      });
    },{maxAttempts:3});
  }
  async function flush() {
    if (!user || flushing || !navigator.onLine || !connected) return;
    flushing = true;
    const current = generation, uid = user.uid, activeJournal = journal;
    let failed = false;
    try {
      const records=db.collection('users').doc(uid).collection('records');
      const ids=[...activeJournal.dirty];
      if(ids.some(id=>id.startsWith('preferences~position~')))positionAt=Date.now();
      for(let i=0;i<ids.length;i+=20){
        if(current!==generation||activeJournal!==journal||!connected)break;
        const group=ids.slice(i,i+20).filter(id=>activeJournal.dirty.has(id))
          .map(id=>({id,entry:activeJournal.entries[id],ref:records.doc(id)}));
        if(!group.length)continue;
        let results;
        try{results=await commitGroup(group,false,activeJournal);}
        catch(e){if(e.code!=='permission-denied')throw e;results=await commitGroup(group,true,activeJournal);}
        if(current!==generation||activeJournal!==journal)return;
        const changes=[];
        for(const [index,{id,entry}] of group.entries()){
          const server=results[index];
          if(server!==entry&&activeJournal.merge(server))changes.push({kind:server.kind,sid:server.sid,no:server.no});
          activeJournal.acknowledge(id,server.op);
        }
        if(changes.length)apply(changes);
        persist();
      }
    } catch (error) {
      failed = true;
      if (current === generation) reconnect(error);
    } finally {
      flushing = false;
      if (!failed||current!==generation) schedule();
    }
  }
  async function accountChanged(next) {
    clearTimeout(pauseTimer);positionAt=0;
    generation++;revision++;connected=checking=false;reason='';failures=quotaUntil=lastFull=0;
    clearTimeout(monitor);clearTimeout(retry);
    stop?.(); stop = null;
    clearTimeout(timer);
    user = next;
    $('cloudLogin').hidden = !!user;
    $('cloudLogout').hidden = !user;
    if($('syncFull'))$('syncFull').hidden = !user;
    $('cloudAccount').textContent = user ? `${user.displayName || user.email} · Google 로그인` : 'Google 계정으로 학습 이어가기';
    if (!user) { schedule(); return; }
    if (owner !== user.uid) {
      persist();
      const saved = read(journalKey(user.uid), null);
      // First account adopts guest work. Switching accounts never copies another user's records.
      if(owner==='guest'&&!saved){
        const current=journal.maps().preferences;
        journal.capture('preferences',Preferences.patch(Preferences.fromLegacy(read('dapchigi.prefs.v1',{})),current.app,current.position),true);
      }
      journal = new Journal(saved || (owner === 'guest' ? journal.serialize() : {}), device);
      owner = user.uid;
      localStorage.setItem('dapchigi.sync.owner', owner);
      persist(); apply();
    }
    listen();
  }
  window.addEventListener('online', () => { db?.enableNetwork().then(()=>listen(false,{start:Date.now(),mode:'reconnect',documents:0,queries:0}));schedule(); });
  window.addEventListener('offline', () => {
    ++revision;stop?.();stop=null;connected=checking=false;
    clearTimeout(monitor);clearTimeout(retry);db?.disableNetwork();schedule();
  });
  function resume(){
    if(!user||!navigator.onLine||document.hidden)return;
    if(!connected&&!checking&&Date.now()>quotaUntil)listen();else schedule();
  }
  window.addEventListener('focus',resume);
  document.addEventListener('visibilitychange',()=>{
    clearTimeout(pauseTimer);
    if(!document.hidden){resume();return;}
    flush();
    pauseTimer=setTimeout(()=>{
      if(!user||!document.hidden||flushing||journal.dirty.size||!connected)return;
      ++revision;stop?.();stop=null;connected=checking=false;
      clearTimeout(retry);clearTimeout(monitor);
      window.dispatchEvent(new Event('sch:sync-paused'));
    },60000);
  });
  window.addEventListener('pagehide',flush);
  window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
  window.addEventListener('sch:quota',()=>reconnect({code:'resource-exhausted'}));
  window.addEventListener('storage', event => {
    if (event.key === journalKey(owner) && event.newValue) {
      const other = JSON.parse(event.newValue);
      const changes=[];
      for (const entry of Object.values(other.entries || {})) if(journal.merge(entry))changes.push({kind:entry.kind,sid:entry.sid,no:entry.no});
      for (const id of other.dirty || []) if (journal.entries[id]?.op === other.entries[id]?.op) journal.dirty.add(id);
      if (changes.length) {persist();apply(changes);}
      schedule();
    }
  });
  $('cloudLogin').addEventListener('click', async () => {
    if (!auth) { status('모바일 실행 주소에서 Google 로그인을 이용해 주세요.'); return; }
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({prompt: 'select_account'});
      await auth.signInWithPopup(provider);
    } catch (error) {
      status(error.code === 'auth/popup-blocked' ? '팝업 허용 후 Google로 로그인을 다시 눌러 주세요.' : error.code === 'auth/popup-closed-by-user' ? '로그인을 취소했습니다. 이 기기에 계속 저장합니다.' : '로그인에 실패했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    }
  });
  $('cloudLogout').addEventListener('click', () => auth?.signOut());
  function syncNow(full){
    if (!user) return $('cloudLogin').click();
    if(!navigator.onLine||checking)return schedule();
    const compare=full&&Date.now()-lastFull>60000;
    window.SCHInkStore?.sync?.(compare);
    listen(compare);
  }
  $('syncNow').addEventListener('click',()=>syncNow(false));
  $('syncFull')?.addEventListener('click',()=>syncNow(true));
  if (window.DAPCHIGI_CLOUD && location.protocol !== 'file:') {
    firebase.initializeApp(window.DAPCHIGI_CLOUD);
    auth = firebase.auth(); db = firebase.firestore();
    auth.languageCode = 'ko';
    auth.onAuthStateChanged(accountChanged);
  } else schedule();
})();
