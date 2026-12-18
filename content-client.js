(() => {
  'use strict';
  const C = window.SCHContentCore;
  const questions = new Map(), originals = new Map(), hashes = new Map(), corrections = new Map();
  for (const subject of window.DAPCHIGI.subjects) for (const q of subject.items) {
    q.sid = subject.id;
    const id = C.key(q.sid, q.no);
    questions.set(id, q);
    originals.set(id, {...q, answer:q.answer.slice(), choices:q.choices.slice()});
  }
  const config = window.DAPCHIGI_CLOUD;
  const cacheKey = `sch.content.corrections.v1.${config?.projectId || 'local'}`;
  let hasBaseline = false;
  let db, auth, roleStop, serial = 0, roleSerial = 0;
  const state = {user:null, admin:false, connected:false, status:'정정 내용 확인 중'};
  const notify = () => window.dispatchEvent(new CustomEvent('sch:content-state', {detail:{...state}}));
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
  const errorMessage = error => {
    if(error.code==='resource-exhausted'||/quota exceeded/i.test(error.message||''))return '서버 사용량 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.';
    if (error.code === 'permission-denied') return '이 작업을 할 권한이 없습니다. 로그인 계정과 관리자 권한을 확인해 주세요.';
    if (error.code === 'unavailable' || !navigator.onLine) return '인터넷 연결을 확인해 주세요. 아직 서버에 저장되지 않았습니다.';
    if (error.code?.startsWith('auth/')) return error.code === 'auth/popup-closed-by-user' ? '로그인이 취소되었습니다.' : 'Google 로그인 창을 열 수 없습니다. 팝업 차단 설정과 인터넷 연결을 확인해 주세요.';
    return error.message || '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  };
  function getHash(id) {
    if (!hashes.has(id)) hashes.set(id, C.basis(originals.get(id)));
    return hashes.get(id);
  }
  // A timestamp, a new revision number or an inactive draft doesn't change what the student reads.
  const visibleCorrection = d => d?.enabled
    ? JSON.stringify([d.explanation, d.reason, d.references, d.answerMode, d.answers, d.reporterName]) : null;
  async function apply(rows, persist = false) {
    const run = ++serial, next = new Map();
    await Promise.all(rows.map(async d => {
      const id = C.key(d.sid, d.no), q = originals.get(id);
      if (q && C.valid(d, q, await getHash(id))) next.set(id, d);
    }));
    if (run !== serial) return;
    const changed = [];
    let visibleChange = false;
    for (const id of new Set([...corrections.keys(), ...next.keys()])) {
      const old = corrections.get(id), d = next.get(id);
      if (JSON.stringify(old) === JSON.stringify(d)) continue;
      if (visibleCorrection(old) !== visibleCorrection(d)) visibleChange = true;
      const q = questions.get(id);
      Object.assign(q, C.effective(originals.get(id), d));
      changed.push({sid:q.sid, no:q.no});
    }
    corrections.clear(); for (const [id,d] of next) corrections.set(id,d);
    if (persist) { try { localStorage.setItem(cacheKey, JSON.stringify(rows)); } catch {} }
    if (changed.length) window.dispatchEvent(new CustomEvent('sch:content-changed', {detail:changed}));
    // Restoring the local cache or first-ever sync is not a new correction.
    if (persist && hasBaseline && visibleChange) window.dispatchEvent(new Event('sch:corrections-applied'));
    if (persist) hasBaseline = true;
  }
  function signedIn(admin = false) {
    if (!db || !auth?.currentUser) throw new Error('Google 계정으로 로그인해 주세요.');
    if (!navigator.onLine) throw new Error('인터넷에 연결한 뒤 저장해 주세요.');
    if (!auth.currentUser.emailVerified) throw new Error('이메일 인증이 완료된 계정으로 로그인해 주세요.');
    if (admin && !state.admin) throw new Error('관리자 계정만 정정 내용을 게시할 수 있습니다.');
    return auth.currentUser.uid;
  }
  async function login() {
    if (!auth) throw new Error('계정 연결을 사용할 수 없습니다. 웹사이트에서 다시 열어 주세요.');
    await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  }
  async function submitReport(q, category, message) {
    const uid = signedIn();
    message = message.trim();
    if (!C.categories.includes(category) || !message || message.length > 4000) throw new Error('제보 종류를 선택하고 내용을 4,000자 이내로 입력해 주세요.');
    if (!questions.has(C.key(q.sid, q.no))) throw new Error('문항을 찾을 수 없습니다.');
    const limit = db.doc(`reportLimits/${uid}`), ref = db.doc(`reports/${uid}~${C.key(q.sid, q.no)}`);
    const profile = db.doc(`talkProfiles/${uid}`);
    await db.runTransaction(async tx => {
      const reporterName = (await tx.get(profile)).data()?.name;
      if (!reporterName) throw new Error('제보하려면 먼저 닉네임을 설정해 주세요.');
      const last = await tx.get(limit);
      if(last.exists){
        const wait=last.data().lastSubmittedAt.toMillis()+10000-Date.now();
        if(wait>0&&wait<=10000)throw Object.assign(new Error('연속 제보는 10초 간격으로 가능합니다.'),{retryAfter:wait});
      }
      if (auth.currentUser?.uid !== uid) throw new Error('로그인 계정이 변경되었습니다. 다시 제출해 주세요.');
      tx.set(limit, {lastSubmittedAt:stamp()});
      tx.set(ref, {uid, sid:q.sid, no:String(q.no), category, message, reporterName, status:'open', moderatorNote:'',
        updatedAt:stamp(), lastSubmittedAt:stamp()});
    });
  }
  async function saveCorrection(q, draft, expectedRevision, enabled = true) {
    const uid = signedIn(true), id = C.key(q.sid,q.no), base = originals.get(id);
    const clean = C.normalize(draft, base.choices.length), hash = await getHash(id);
    const ref = db.doc(`corrections/${id}`);
    return db.runTransaction(async tx => {
      const current = await tx.get(ref), revision = current.exists ? current.data().revision : 0;
      if (revision !== expectedRevision) throw new Error('다른 창에서 정정 내용이 변경됐습니다. 현재 게시본을 다시 불러온 뒤 편집해 주세요.');
      if (auth.currentUser?.uid !== uid) throw new Error('로그인 계정이 변경되었습니다.');
      const value = {...clean, sid:q.sid, no:String(q.no), basis:hash, enabled, revision:revision+1, updatedAt:stamp()};
      tx.set(ref,value);
      tx.set(ref.collection('history').doc(String(value.revision)), {correction:value, editorUid:uid, updatedAt:stamp()});
      return value.revision;
    });
  }
  async function moderate(id, status, moderatorNote, previous) {
    signedIn(true);
    if (!Object.hasOwn(C.statuses,status) || moderatorNote.length > 2000) throw new Error('처리 상태와 답변을 확인해 주세요.');
    const ref = db.doc(`reports/${id}`);
    await db.runTransaction(async tx => {
      const report=await tx.get(ref);
      if(!report.exists)throw new Error('제보를 찾을 수 없습니다.');
      const old=report.data(),note=moderatorNote.trim();
      if(previous&&(!previous.lastSubmittedAt.isEqual(old.lastSubmittedAt)||previous.status!==old.status||previous.moderatorNote!==old.moderatorNote))
        throw new Error('제보가 변경됐습니다. 작성한 답변을 복사하고 새로 불러와 확인해 주세요.');
      if(old.status===status&&old.moderatorNote===note)return;
      if(!note&&(old.moderatorNote||['resolved','dismissed'].includes(status)))throw new Error('제보자에게 보낼 답변을 작성해 주세요.');
      tx.update(ref,{status,moderatorNote:note,updatedAt:stamp()});
    });
  }
  const api = window.SCHContent = {state, questions, originals, corrections, login, errorMessage, submitReport, saveCorrection, moderate,
    get db(){return db;}, get auth(){return auth;}, getHash};
  api.ready = (async () => {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey));
      if (Array.isArray(cached)) { await apply(cached); hasBaseline = true; }
    } catch {}
    if (!window.firebase || !config?.projectId) {state.status='저장된 정정 내용 사용 중'; notify(); return;}
    try {
      const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(config);
      auth = app.auth(); db = app.firestore();
      auth.languageCode = 'ko';
      auth.onAuthStateChanged(user => {
        const run = ++roleSerial;
        roleStop?.(); state.user=user; state.admin=false; notify();
        if (user) roleStop=db.doc(`admins/${user.uid}`).onSnapshot(s => {
          if (run === roleSerial) {state.admin=s.exists && s.data().active === true; notify();}
        },()=>{if(run===roleSerial){state.admin=false;notify();}});
      });
      db.collection('corrections').onSnapshot({includeMetadataChanges:true}, async snapshot => {
        if (snapshot.metadata.fromCache) return;
        await apply(snapshot.docs.map(d=>d.data()), true);
        state.connected=true; state.status='정정 내용 최신'; notify();
      },()=>{state.connected=false;state.status='정정 서버 연결 대기 · 저장된 내용 사용 중';notify();});
      window.addEventListener('offline',()=>{state.connected=false;state.status='오프라인 · 저장된 정정 내용 사용 중';notify();});
    } catch { state.status='정정 서버 연결 대기 · 저장된 내용 사용 중'; notify(); }
  })();
})();
