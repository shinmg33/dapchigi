(() => {
  'use strict';
  const C = window.SCHContentCore;
  const questions = new Map(), originals = new Map(), hashes = new Map(), corrections = new Map();
  const bank = window.DAPCHIGI;
  if (bank.schemaVersion === undefined) {
    C.restoreExams(bank.subjects); // Historical comparison preview only.
  } else if (bank.schemaVersion !== 1 || !bank.count || !bank.subjects.every(s => s.compiledBankSchema === 1)) {
    throw Error('Invalid question bank format');
  }
  for (const subject of window.DAPCHIGI.subjects) for (const q of subject.items) {
    if (bank.schemaVersion && q.sid !== subject.id) throw Error('Question subject mismatch');
    q.sid = subject.id;
    const source = subject.compiledBankSchema === 1 ? q : window.SCHReviewedBank.apply(C.sourceQuestion(q));
    // Keep object identity for subject lists, but discard fields deliberately
    // removed by sourceQuestion. An old table can otherwise split restored
    // paragraphs using offsets from an unrelated page (e.g. pm 718).
    if(source!==q){
      for(const field of Object.keys(q))if(!Object.hasOwn(source,field))delete q[field];
      Object.assign(q,source);
    }
    const id = C.key(q.sid, q.no);
    if (bank.schemaVersion && questions.has(id)) throw Error('Duplicate question ID ' + id);
    questions.set(id, q);
    originals.set(id, {...q, answer:q.answer.slice(), choices:q.choices.slice()});
  }
  if (bank.schemaVersion && questions.size !== bank.count) throw Error('Question bank count mismatch');
  const config = window.DAPCHIGI_CLOUD;
  const cacheKey = `sch.content.corrections.v1.${config?.projectId || 'local'}`;
  let hasBaseline = false;
  let db, auth, roleStop, roleSerial = 0, cacheTimer;
  const metrics={full:0,changes:0,checked:0,documents:0,firstMs:null,lastMs:0};
  const started=Date.now();
  function saveCache(){
    if(cacheTimer)clearTimeout(cacheTimer);
    cacheTimer=null;
    try {localStorage.setItem(cacheKey,JSON.stringify([...corrections.values()]));} catch {}
  }
  window.addEventListener?.('pagehide',()=>{if(cacheTimer)saveCache();});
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
    ? JSON.stringify([d.stem,d.choices,d.stemMissing,d.explanation,d.reason,d.references,d.answerMode,d.answers,d.reporterName,d.editorName,d.figure,d.answerFigure]) : null;
  async function apply(rows, persist = false, delta=false) {
    const next = new Map(), touched=new Set();
    await Promise.all(rows.map(async row => {
      const d=persist?row.value:row;
      const id=persist?row.id:C.key(d.sid,d.no),q=originals.get(id);
      if(!q)return;
      touched.add(id);
      if(!d||C.key(d.sid,d.no)!==id)return;
      if(persist)metrics.checked++;
      if (C.valid(d, q, await getHash(id))) next.set(id, d);
    }));
    const changed = [];
    let visibleChange = false;
    for (const id of delta?touched:new Set([...corrections.keys(), ...next.keys()])) {
      const old = corrections.get(id), d = next.get(id);
      if (JSON.stringify(old) === JSON.stringify(d)) continue;
      if (visibleCorrection(old) !== visibleCorrection(d)) visibleChange = true;
      const q = questions.get(id);
      const previousGrading=q.gradingVersion;
      Object.assign(q, C.effective(originals.get(id), d));
      if(d)corrections.set(id,d);else corrections.delete(id);
      changed.push({sid:q.sid,no:q.no,gradingChanged:previousGrading!==q.gradingVersion});
    }
    if(persist&&(!delta||changed.length)){
      if(!delta||corrections.size<100)saveCache();
      else cacheTimer??=setTimeout(saveCache,250);
    }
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
  async function checkReportPhotos(){
    const run=roleSerial;
    if(!db||!state.user||api.reportPhotoEnabled)return;
    try{
      const settings=await db.doc('reviewControl/reportPhotos').get({source:'server'});
      if(run!==roleSerial||settings.data()?.enabled!==true)return;
      api.reportPhotoEnabled=true;
      window.dispatchEvent(new Event('sch:report-photos'));
    }catch{} // Older deployments offer local text recognition only.
  }
  async function submitReport(q, category, message, previous, followUp, suggestion, photo) {
    const uid = signedIn();
    message = message.trim();
    if (!C.categories.includes(category) || !message || message.length > 4000) throw new Error('수정 요청을 4,000자 이내로 입력해 주세요.');
    if (!questions.has(C.key(q.sid, q.no))) throw new Error('문항을 찾을 수 없습니다.');
    const limit = db.doc(`reportLimits/${uid}`), ref = db.doc(`reports/${uid}~${C.key(q.sid, q.no)}`);
    const profile = db.doc(`talkProfiles/${uid}`);
    const picture=db.doc('reportImages/'+uid+'~'+C.key(q.sid,q.no));
    let jpeg;
    if(photo!=null){
      if(previous||!api.reportPhotoEnabled||typeof photo!=='string'||!/^data:image\/jpeg;base64,\/9j\//.test(photo))
        throw Error('사진을 보낼 수 없어요. 다시 선택해 주세요.');
      jpeg=firebase.firestore.Blob.fromBase64String(photo.split(',')[1]);
      if(jpeg.toUint8Array().length>307200)throw Error('사진 크기를 줄여 주세요.');
    }
    await db.runTransaction(async tx => {
      let extra={},attachment=jpeg;
      if(previous){
        const old=await readCurrent(tx,ref,previous);
        if(old.uid!==uid||!C.reportState(old).canFollowUp||!followUp?.trim()||followUp.length>4000)
          throw Error('추가 설명을 확인하고 최신 제보를 다시 열어 주세요.');
        extra={followUp:followUp.trim(),previousNote:old.moderatorNote||old.previousNote||''};
        if(old.hasPhoto){
          const existing=(await tx.get(picture)).data();
          if(!existing?.photo||!existing.at.isEqual(old.lastSubmittedAt))throw Error('제보 사진을 다시 확인해 주세요.');
          attachment=existing.photo;
        }
        if(suggestion)extra.suggestion=C.normalize(suggestion,originals.get(C.key(q.sid,q.no)).choices.length);
      }
      const reporterName = (await tx.get(profile)).data()?.name;
      if (!reporterName) throw new Error('제보하려면 먼저 닉네임을 설정해 주세요.');
      const last = await tx.get(limit);
      if(last.exists){
        const wait=last.data().lastSubmittedAt.toMillis()+10000-Date.now();
        if(wait>0&&wait<=10000)throw Object.assign(new Error('연속 제보는 10초 간격으로 가능합니다.'),{retryAfter:wait});
      }
      if (auth.currentUser?.uid !== uid) throw new Error('로그인 계정이 변경되었습니다. 다시 제출해 주세요.');
      tx.set(limit, {lastSubmittedAt:stamp()});
      if(attachment){
        extra.hasPhoto=true;
        tx.set(picture,{uid,photo:attachment,at:stamp()});
      }else if(api.reportPhotoEnabled)tx.delete(picture);
      tx.set(ref, {uid, sid:q.sid, no:String(q.no), category, message, reporterName, status:'open', moderatorNote:'', ...extra,
        updatedAt:stamp(), lastSubmittedAt:stamp()});
    });
  }
  const followUp=(r,text,patch)=>submitReport(r,r.category,r.message,r,text,patch);
  const reportId=r=>r.uid+'~'+C.key(r.sid,r.no);
  function checkOwner(uid){
    if(auth.currentUser?.uid!==uid||state.user?.uid!==uid)throw Error('로그인 계정이 변경되었습니다.');
  }
  async function readCurrent(tx,ref,r){
    const old=(await tx.get(ref)).data();
    if(!old||reportId(old)!==reportId(r)||!old.lastSubmittedAt.isEqual(r.lastSubmittedAt)||
      !old.updatedAt.isEqual(r.updatedAt)||old.status!==r.status||old.proposal?.id!==r.proposal?.id)
      throw Error('제보가 바뀌었어요. 최신 내용을 다시 확인해 주세요.');
    return old;
  }
  async function readVersion(tx,base,revision,allowReset=false){
    const key=C.key(base.sid,base.no),ref=db.doc('corrections/'+key);
    const old=(await tx.get(ref)).data(),basis=await getHash(key);
    if((old?.revision??0)!==revision)throw Error('다른 창에서 문항이 변경됐어요. 작성한 내용을 복사하고 최신 문항을 다시 열어 주세요.');
    if(old&&!allowReset&&!C.valid(old,base,basis))throw Error('문항 원본이 바뀌었어요. 앱을 업데이트하고 다시 확인해 주세요.');
    return {ref,basis,revision,current:{...base,...C.effective(base,old)}};
  }
  function writeRevision(tx,uid,base,version,patch,enabled,credit={},report){
    checkOwner(uid);
    const {ref}=version;
    const {value,history}=C.revisionPair(base,version,patch,enabled,credit,uid,stamp(),report&&reportId(report));
    tx.set(ref,value);
    tx.set(ref.collection('history').doc(String(value.revision)),history);
    return value.revision;
  }
  async function saveCorrection(q,draft,revision,enabled=true){
    const uid=signedIn(true),base=originals.get(C.key(q.sid,q.no));
    return db.runTransaction(async tx=>writeRevision(tx,uid,base,await readVersion(tx,base,revision,true),draft,enabled));
  }
  async function editQuestion(q,draft,revision,owner,name){
    const uid=signedIn(),base=originals.get(C.key(q.sid,q.no));
    if(!base||uid!==owner||!name)throw Error('로그인 계정과 닉네임을 다시 확인해 주세요.');
    return db.runTransaction(async tx=>{
      const editorName=(await tx.get(db.doc('talkProfiles/'+uid))).data()?.name;
      if(!editorName||editorName!==name)throw Error('닉네임을 다시 확인해 주세요.');
      const version=await readVersion(tx,base,revision);
      const comparison=C.comparePatch(base,version.current,draft);
      return writeRevision(tx,uid,base,version,comparison.patch,true,{editorName});
    });
  }
  async function requestDetails(id,r,note){
    const uid=signedIn(true),ref=db.doc('reports/'+id);
    await db.runTransaction(async tx=>{
      const old=await readCurrent(tx,ref,r);
      if(C.reportState(old).locked||!note.trim()||note.length>1000)
        throw Error('제보 상태와 추가 질문을 확인해 주세요.');
      checkOwner(uid);
      tx.update(ref,{status:'reviewing',moderatorNote:note.trim(),automation:{phase:'clarify'},updatedAt:stamp()});
    });
  }
  function manualProposal(base,version,draft,category,id=crypto.randomUUID()){
    return {id,manual:true,basis:version.basis,revision:version.revision,
      ...C.comparePatch(base,version.current,draft,category)};
  }
  // An administrator can exchange a private proposal even when the review
  // worker is offline. The two approval paths cannot consume each other's votes.
  async function sendProposal(r,q,draft,revision){
    const uid=signedIn(true),ref=db.doc('reports/'+reportId(r)),base=originals.get(C.key(r.sid,r.no));
    if(q!==base)throw Error('제보와 문항이 일치하지 않습니다.');
    await db.runTransaction(async tx=>{
      const old=await readCurrent(tx,ref,r);
      if(!C.reportState(old).canPropose)
        throw Error('현재 수정안을 보낼 수 없는 제보입니다.');
      const version=await readVersion(tx,base,revision);
      const proposal=manualProposal(base,version,draft,C.reportCategory(old.category,old.message));
      const {vote,voteId,votedAt,...rest}=old;
      checkOwner(uid);
      tx.set(ref,{...rest,proposal,automation:{phase:'approval'},status:'reviewing',approvalRequested:false,
        previousNote:old.moderatorNote||old.previousNote||'',moderatorNote:'',updatedAt:stamp()});
    });
  }
  async function submitVote(r,vote){
    const {auth,db,state}=this,uid=state.user?.uid;
    const current=()=>uid&&uid===auth?.currentUser?.uid&&uid===state.user?.uid;
    if(!current()||r.uid!==uid||!C.reportState(r).canRespond||r.proposal.manual||!['O','X'].includes(vote))
      throw Error('제보를 다시 확인해 주세요.');
    const ref=db.doc('reports/'+reportId(r));
    await db.runTransaction(async tx=>{
      const old=(await tx.get(ref)).data();
      if(!current()||!old||reportId(old)!==reportId(r)||!C.reportState(old).canRespond||
         !old.lastSubmittedAt?.isEqual(r.lastSubmittedAt)||!sameFields(old.proposal,r.proposal))
        throw Error('이미 응답했거나 수정안이 바뀌었어요. 최신 상태를 확인해 주세요.');
      const time=stamp();
      tx.update(ref,{vote,voteId:old.proposal.id,votedAt:time,updatedAt:time});
    });
  }
  async function respondToProposal(r,vote){
    const uid=signedIn(),ref=db.doc('reports/'+reportId(r));
    if(r.uid!==uid||!['O','X'].includes(vote))throw Error('제보자 계정과 수정안을 다시 확인해 주세요.');
    return db.runTransaction(async tx=>{
      const old=await readCurrent(tx,ref,r),p=old.proposal;
      if(old.uid!==uid||!C.reportState(old).manualVote||old.approvalRequested!==false||!sameFields(p,r.proposal)||
          old.reporterName!==r.reporterName)throw Error('수정안을 다시 확인해 주세요.');
      checkOwner(uid);
      if(vote==='X'){
        tx.update(ref,{automation:{phase:'changes'},updatedAt:stamp()});
        return;
      }
      const base=originals.get(C.key(old.sid,old.no));
      if(!base||!Number.isSafeInteger(p.revision)||p.revision<0||!p.patch)
        throw Error('수정안을 다시 확인해 주세요.');
      const version=await readVersion(tx,base,p.revision);
      // The reporter approves what was shown, including the before/after text.
      // Reconstruct it against this transaction's exact version before writing.
      const preview=C.comparePatch(base,version.current,p.patch,C.reportCategory(old.category,old.message));
      if(!sameFields(p,{id:p.id,manual:true,basis:version.basis,revision:version.revision,...preview}))
        throw Error('문항이 수정안과 일치하지 않아요. 관리자에게 재검토를 요청해 주세요.');
      return applyManual(tx,uid,ref,old,base,version);
    });
  }
  // Firestore does not preserve the insertion order of map keys.
  function sameFields(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameFields(a[k],b[k]));
  }
  async function activeOffer(tx,uid,ref,r,publishing=false){
    const old=await readCurrent(tx,ref,r);
    const flow=C.reportState(old);
    if(old.uid!==uid||!(publishing?flow.canEditOffer:flow.canHandoff)||
      ['category','message','reporterName','moderatorNote','followUp','suggestion','automation','proposal',
        'approvalRequested','vote','voteId','votedAt']
        .some(k=>!sameFields(old[k],r[k])))throw Error('제보 상태가 바뀌었어요. 최신 수정안을 다시 확인해 주세요.');
    checkOwner(uid);
    return old;
  }
  async function deferToAdmin(r){
    const uid=signedIn(),ref=db.doc('reports/'+reportId(r));
    if(r.uid!==uid)throw Error('제보자 계정을 다시 확인해 주세요.');
    await db.runTransaction(async tx=>{
      await activeOffer(tx,uid,ref,r);
      tx.update(ref,{automation:{phase:'admin'},updatedAt:stamp()});
    });
  }
  async function publishReporterEdit(r,draft,revision){
    const uid=signedIn(),ref=db.doc('reports/'+reportId(r)),base=originals.get(C.key(r.sid,r.no));
    if(r.uid!==uid||!base||!Number.isSafeInteger(revision)||revision<0)
      throw Error('제보자 계정과 현재 문항의 판을 다시 확인해 주세요.');
    return db.runTransaction(async tx=>{
      const old=await activeOffer(tx,uid,ref,r,true),p=old.proposal;
      const version=await readVersion(tx,base,revision);
      if(old.automation.phase==='decision'){
        // A rejected or obsolete offer is never an approval target. Compare
        // the reporter's fresh draft with the current published version.
        const next=manualProposal(base,version,draft,C.reportCategory(old.category,old.message));
        if(sameFields(next.patch,p?.patch))
          throw Error('이전 수정안은 승인할 수 없어요. 최신 문항을 기준으로 새 수정안을 작성해 주세요.');
        return applyManual(tx,uid,ref,old,base,version,next,true);
      }
      const {id,manual,basis,revision:proposedRevision,...shown}=p;
      // The worker keeps its version in a private job checked by the rules.
      // A manual proposal carries the version in the report itself.
      if(!p.patch||(manual===true&&(basis!==version.basis||proposedRevision!==revision)))
        throw Error('수정안과 현재 문항의 판이 달라요. 관리자에게 검토를 맡겨 주세요.');
      const original=C.comparePatch(base,version.current,p.patch,C.reportCategory(old.category,old.message));
      const edited=manualProposal(base,version,draft,C.reportCategory(old.category,old.message),id);
      // The worker has no DOMParser to extract a fallback from bundled HTML.
      if(!manual&&shown.before===''&&base.bodyHtml&&!version.current.adminCorrection)
        original.before=edited.before='';
      if(!sameFields(shown,original))
        throw Error('기존 수정안이 현재 문항과 달라요. 관리자에게 검토를 맡겨 주세요.');
      return applyManual(tx,uid,ref,old,base,version,edited,true);
    });
  }
  async function applyManual(tx,uid,ref,old,base,version,replacement=null,reporterEdited=false){
    const p=replacement||old.proposal,credit={},adminReview=replacement&&!reporterEdited;
    // Reports predating the public credit notice remain anonymous.
    if(Object.hasOwn(old,'reporterName')||reporterEdited){
      const profile=(await tx.get(db.doc('talkProfiles/'+old.uid))).data();
      if(!profile?.name)throw Error('수정하려면 먼저 닉네임을 설정해 주세요.');
      if(Object.hasOwn(old,'reporterName')){
        if(profile.name!==old.reporterName)throw Error('등록한 닉네임이 일치하지 않습니다.');
        credit.reporterName=profile.name;
      }
    }
    if(adminReview)signedIn(true);
    const appliedRevision=writeRevision(tx,uid,base,version,p.patch,true,credit,old);
    const remove=firebase.firestore.FieldValue.delete();
    const approved=reporterEdited&&old.automation.phase==='admin'&&sameFields(p.patch,old.proposal.patch);
    tx.update(ref,{status:'resolved',automation:{phase:'applied'},appliedRevision,appliedProposal:p,proposal:remove,suggestion:remove,
      approvalRequested:false,updatedAt:stamp(),
      ...(adminReview||reporterEdited?{vote:remove,voteId:remove,votedAt:remove}:{}),
      ...(adminReview?{adminReviewed:true}:reporterEdited?{reporterEdited:true}:{}),
      moderatorNote:adminReview?'관리자가 검수한 수정안을 문항에 반영했습니다.':
        reporterEdited&&!approved?'직접 다듬은 수정안을 문항에 반영했습니다.':'확인하신 수정안을 문항에 반영했습니다.'});
    return appliedRevision;
  }
  // An administrator can replace a pending proposal. Its vote does not
  // apply to the newly reviewed patch, even if both patches look alike.
  async function publishAsAdmin(r,q,draft,revision){
    const uid=signedIn(true),id=reportId(r),base=originals.get(C.key(r.sid,r.no));
    if(!base||q!==base||(r.id!==undefined&&r.id!==id))throw Error('제보와 문항이 일치하지 않습니다.');
    if(!Number.isSafeInteger(revision)||revision<0)throw Error('현재 문항의 판을 다시 확인해 주세요.');
    const ref=db.doc('reports/'+id);
    return db.runTransaction(async tx=>{
      const old=await readCurrent(tx,ref,r);
      const fields=['category','message','reporterName','moderatorNote','followUp','suggestion','automation',
        'proposal','approvalRequested','vote','voteId','votedAt'];
      if(!C.reportState(old).canPublish||fields.some(k=>!sameFields(old[k],r[k])))
        throw Error('제보 상태가 바뀌었어요. 최신 내용을 다시 확인해 주세요.');
      const version=await readVersion(tx,base,revision);
      const proposal=manualProposal(base,version,draft,C.reportCategory(old.category,old.message));
      return applyManual(tx,uid,ref,old,base,version,proposal);
    });
  }
  // Older versions recorded consent separately. Let administrators finish
  // those already pending requests without requiring a second reporter vote.
  async function publishReviewed(r,q,draft,revision){
    const uid=signedIn(true),ref=db.doc('reports/'+reportId(r)),base=originals.get(C.key(r.sid,r.no));
    return db.runTransaction(async tx=>{
      const old=await readCurrent(tx,ref,r),p=old.proposal;
      const version=await readVersion(tx,base,revision);
      if(q!==base||!C.reportState(old).legacy||
        p.basis!==version.basis||p.revision!==revision||
        JSON.stringify(C.normalize(draft,base.choices.length))!==JSON.stringify(C.normalize(p.patch,base.choices.length)))
        throw Error('승인 이후 문항이나 수정안이 바뀌었습니다. 최신 문항에서 다시 승인을 요청하세요.');
      return applyManual(tx,uid,ref,old,base,version);
    });
  }
  async function moderate(id, status, moderatorNote, previous) {
    const uid=signedIn(true);
    if (!Object.hasOwn(C.statuses,status) || moderatorNote.length > 2000) throw new Error('처리 상태와 답변을 확인해 주세요.');
    const ref = db.doc(`reports/${id}`);
    await db.runTransaction(async tx => {
      const report=await tx.get(ref);
      if(!report.exists)throw new Error('제보를 찾을 수 없습니다.');
      const old=report.data(),note=moderatorNote.trim();
      checkOwner(uid);
      if(C.reportState(old).locked||(status==='resolved'&&old.status!=='resolved'))
        throw Error('수정안을 게시해야 문항 반영으로 표시됩니다.');
      if(previous&&(!previous.lastSubmittedAt.isEqual(old.lastSubmittedAt)||previous.status!==old.status||previous.moderatorNote!==old.moderatorNote))
        throw new Error('제보가 변경됐습니다. 작성한 답변을 복사하고 새로 불러와 확인해 주세요.');
      if(old.status===status&&old.moderatorNote===note)return;
      if(!note&&(old.moderatorNote||['resolved','dismissed'].includes(status)))throw new Error('제보자에게 보낼 답변을 작성해 주세요.');
      tx.update(ref,{status,moderatorNote:note,updatedAt:stamp()});
    });
  }
  const api = window.SCHContent = {state, questions, originals, corrections, login, errorMessage, submitReport, saveCorrection, moderate,
    followUp,editQuestion,requestDetails,sendProposal,submitVote,respondToProposal,publishReviewed,publishAsAdmin,
    publishReporterEdit,deferToAdmin,reportPhotoEnabled:false,checkReportPhotos,
    metrics,get db(){return db;}, get auth(){return auth;}, getHash};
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
        roleStop?.(); api.reportPhotoEnabled=false; state.user=user; state.admin=false; notify();
        if(user&&document.getElementById('reportDialog')?.open)checkReportPhotos();
        if (user) roleStop=db.doc(`admins/${user.uid}`).onSnapshot(s => {
          if (run === roleSerial) {state.admin=s.exists && s.data().active === true; notify();}
        },()=>{if(run===roleSerial){state.admin=false;notify();}});
      });
      let reconcile=true, tail=Promise.resolve();
      db.collection('corrections').onSnapshot({includeMetadataChanges:true}, snapshot => {
        // Changes are relative to the preceding snapshot, even if it was
        // pending or cache-only. Reconcile after any such gap, in order.
        tail=tail.then(async()=>{
          if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){reconcile=true;return;}
          const start=Date.now();
          const rows=reconcile?snapshot.docs.map(d=>({id:d.id,value:d.data()})):
            snapshot.docChanges().map(c=>({id:c.doc.id,value:c.type==='removed'?null:c.doc.data()}));
          if(reconcile)metrics.full++;else metrics.changes+=rows.length;
          metrics.documents+=rows.length;
          await apply(rows,true,!reconcile);
          reconcile=false;
          metrics.firstMs??=Date.now()-started;
          metrics.lastMs=Date.now()-start;
          state.connected=true; state.status='정정 내용 최신'; notify();
        }).catch(()=>{reconcile=true;state.connected=false;state.status='정정 자료 재확인 대기';notify();});
        return tail;
      },()=>{state.connected=false;state.status='정정 서버 연결 대기 · 저장된 내용 사용 중';notify();});
      window.addEventListener('offline',()=>{reconcile=true;state.connected=false;state.status='오프라인 · 저장된 정정 내용 사용 중';notify();});
    } catch { state.status='정정 서버 연결 대기 · 저장된 내용 사용 중'; notify(); }
  })();
})();
