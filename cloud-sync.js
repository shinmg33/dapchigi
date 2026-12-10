(() => {
  'use strict';
  const {Journal, KINDS, newer} = window.DapchigiSyncCore;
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
  const $ = id => document.getElementById(id);
  const status = text => { $('syncStatus').textContent = text; };
  const persist = () => localStorage.setItem(journalKey(owner), JSON.stringify(journal.serialize()));
  persist();
  function apply() {
    const maps = journal.maps();
    for (const kind of KINDS) localStorage.setItem(keys[kind], JSON.stringify(maps[kind]));
    window.dispatchEvent(new CustomEvent('dapchigi:remote', {detail: maps}));
  }
  function capture(kind, map) {
    try { journal.capture(kind, map); persist(); schedule(); }
    catch (error) { status(`기기 저장 완료 · 동기화 보류: ${error.message}`); }
  }
  window.DAPCHIGI_SYNC = {capture, capturePreferences(changes, positions) {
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
      journal = candidate; persist(); apply(); schedule();
    } catch (error) { status(`가져오기 실패 · ${error.message}`); }
    finally { event.target.value = ''; }
  });
  function schedule() {
    clearTimeout(timer);
    if (!user) { status('이 기기에 저장 중 · 로그인하면 기록과 학습 조건이 연결됩니다'); return; }
    if (!navigator.onLine) { status('오프라인 · 연결되면 기록과 학습 조건을 전송합니다'); return; }
    status(journal.dirty.size ? '학습 동기화 중…' : '모든 변경사항 동기화됨');
    if (journal.dirty.size) timer = setTimeout(flush, 600);
  }
  async function flush() {
    if (!user || flushing || !navigator.onLine) return;
    flushing = true;
    const current = generation, uid = user.uid, activeJournal = journal;
    let failed = false;
    try {
      for (const id of [...activeJournal.dirty]) {
        if (current !== generation) break;
        const entry = activeJournal.entries[id];
        const ref = firebase.firestore().collection('users').doc(uid).collection('records').doc(id);
        const remote = await db.runTransaction(async tx => {
          const snap = await tx.get(ref);
          if (!snap.exists || (entry.clock !== 0 && newer(entry, snap.data()))) { tx.set(ref, entry); return null; }
          return snap.data();
        }, {maxAttempts: 3});
        if (current !== generation) break;
        if (remote && activeJournal.merge(remote)) apply();
        activeJournal.acknowledge(id, entry.op);
        persist();
      }
    } catch (error) {
      failed = true;
      if (current === generation) status(`동기화 대기 · ${error.code === 'permission-denied' ? '계정 연결을 확인해 주세요' : '연결 후 다시 시도합니다'}`);
    } finally {
      flushing = false;
      if (!failed) schedule();
      if (failed && user) timer = setTimeout(flush, 15000);
    }
  }
  async function accountChanged(next) {
    generation++;
    stop?.(); stop = null;
    clearTimeout(timer);
    user = next;
    $('cloudLogin').hidden = !!user;
    $('cloudLogout').hidden = !user;
    $('cloudAccount').textContent = user ? `${user.displayName || user.email} · 학습 연결됨` : 'Google 계정으로 학습 이어가기';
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
    const current = generation;
    status('다른 기기의 기록과 학습 조건을 가져오는 중…');
    stop = db.collection('users').doc(user.uid).collection('records').onSnapshot(snapshot => {
      if (current !== generation) return;
      let changed = false;
      snapshot.docChanges().forEach(change => { if (change.type !== 'removed') changed = journal.merge(change.doc.data()) || changed; });
      if (changed) { persist(); apply(); }
      if (!snapshot.metadata.fromCache) schedule();
    }, () => status('동기화에 연결하지 못했습니다. 기기 기록은 유지됩니다.'));
    if (!navigator.onLine) schedule();
  }
  window.addEventListener('online', () => { db?.enableNetwork().then(schedule); schedule(); });
  window.addEventListener('offline', () => { db?.disableNetwork(); schedule(); });
  window.addEventListener('focus', () => { if (user) schedule(); });
  window.addEventListener('storage', event => {
    if (event.key === journalKey(owner) && event.newValue) {
      const other = JSON.parse(event.newValue);
      let changed = false;
      for (const entry of Object.values(other.entries || {})) changed = journal.merge(entry) || changed;
      for (const id of other.dirty || []) if (journal.entries[id]?.op === other.entries[id]?.op) journal.dirty.add(id);
      if (changed) apply();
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
  $('syncNow').addEventListener('click', () => { if (user) flush(); else $('cloudLogin').click(); });
  if (window.DAPCHIGI_CLOUD && location.protocol !== 'file:') {
    firebase.initializeApp(window.DAPCHIGI_CLOUD);
    auth = firebase.auth(); db = firebase.firestore();
    auth.languageCode = 'ko';
    auth.onAuthStateChanged(accountChanged);
  } else schedule();
})();
