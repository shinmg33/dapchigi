// Only review fields and explicitly selected image crops cross the account boundary.
const stamp=()=>firebase.firestore.FieldValue.serverTimestamp();
const read=ref=>ref.get({source:'server'});
const itemId=i=>String(i).padStart(4,'0');
const cropId=i=>String(i).padStart(6,'0');
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const conflict='다른 기기에서 검토 내용이 바뀌었습니다. 현재 입력을 확인한 뒤 최신본을 여세요.';
const invalid='원문과 동기화된 문항이 일치하지 않습니다. 원본 PC에서 확인하세요.';
const bytes=s=>new TextEncoder().encode(s);
const encode=(value,max)=>{
  const json=JSON.stringify(value);
  assert(bytes(json).length<=max,'한 문항의 검토 내용이 너무 큽니다. 원본 PC에서 검토해 주세요.');
  return json;
};
const ownerKey=async uid=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(uid)))]
  .map(n=>n.toString(16).padStart(2,'0')).join('');
function message(e){
  if(e.code==='auth/unauthorized-domain')return 'Firebase 로그인 허용 도메인에 127.0.0.1을 등록해야 합니다.';
  if(e.code==='auth/popup-closed-by-user')return '관리자 로그인을 취소했습니다.';
  if(e.code==='permission-denied')return '관리자 권한과 계정 검토함의 Firebase 규칙을 확인하세요.';
  if(e.code==='resource-exhausted')return '동기화 사용량 한도에 도달했습니다. 잠시 후 다시 시도하세요.';
  if(e.code||e instanceof TypeError)return '계정에 연결할 수 없습니다. 네트워크와 로그인 상태를 확인하세요.';
  return e.message;
}
function validDraft(d,original){
  assert(d&&original&&d.number===original.number&&d.basis===original.basis&&
    ['choice','written','ox'].includes(d.kind)&&Array.isArray(d.choices)&&d.choices.length<=20&&
    d.choices.every(s=>typeof s==='string')&&Array.isArray(d.answer)&&
    d.answer.every(n=>Number.isInteger(n)&&n>0&&n<=d.choices.length)&&
    ['stem','explanation','reason','repeat'].every(k=>typeof d[k]==='string')&&
    typeof d.reviewed==='boolean'&&typeof d.hide==='boolean',invalid);
  return d;
}
async function load(ref,check,phase='ready'){
  check();
  const before=(await read(ref)).data();
  assert(before?.status===phase,conflict);
  const rows=await read(ref.collection('items'));
  const head=(await read(ref)).data();
  check();
  assert(head?.status===phase&&head.rev===before.rev,conflict);
  assert(rows.size===head.count&&head.v===1,invalid);
  const items=rows.docs.map((snap,i)=>{
    const {base,edit,rev}=snap.data(),item=JSON.parse(base);
    assert(snap.id===itemId(i)&&rev<=head.rev&&Array.isArray(item.notes)&&
      (typeof item.labels==='string'||Array.isArray(item.labels))&&Array.isArray(item.regions)&&item.regions.length&&
      item.regions.every(r=>['answer','question','shared'].includes(r.role)&&Number.isInteger(r.index)
        &&r.index>=0&&r.index<1000000&&Number.isInteger(r.page)),invalid);
    item.draft=validDraft(JSON.parse(edit),item.original);
    assert(item.draft.kind!=='ox'||Array.isArray(item.ox),invalid);
    return item;
  });
  assert(items[head.pos]?.draft.number===head.number,invalid);
  return {head,items};
}

// Optimistic version checks run inside the transaction, including retries. No last-writer-wins.
function remoteSession(ref,check,head,items){
  let version=head.rev,position=head.pos,active=true;
  const guard=()=>{assert(active,'종료한 검토 작업입니다.');check();};
  async function picture(region){
    guard();
    const snap=await read(ref.collection('crops').doc(cropId(region.index)));
    guard();assert(snap.exists,'원문 이미지가 없습니다. 원본 PC에서 확인하세요.');
    const blob=snap.data().webp,raw=blob.toUint8Array();
    assert(String.fromCharCode(...raw.slice(0,4))==='RIFF'&&String.fromCharCode(...raw.slice(8,12))==='WEBP',invalid);
    const img=new Image();
    img.src='data:image/webp;base64,'+blob.toBase64();
    await img.decode();guard();
    return img;
  }
  function saver(indicator,cursor){
    const dirty=new Map();
    let timer,pending,serial=0,failed=false;
    function mark(key='position'){
      if(!active||key==='position'&&position===cursor()&&!dirty.size&&!pending)return;
      dirty.set(key,++serial);
      indicator('saving');
      clearTimeout(timer);timer=setTimeout(()=>flush().catch(()=>{}),450);
    }
    async function save(){
      while(active&&dirty.size){
        guard();
        const upto=serial,expected=version,pos=cursor();
        const edits=[...dirty.keys()].filter(k=>k.startsWith('edits:')).map(k=>{
          const i=Number(k.split(':')[1]),item=items[i];
          return [itemId(i),encode(validDraft(item.draft,item.original),300000)];
        });
        const progress={pos,number:items[pos].draft.number,done:items.filter(r=>r.draft.reviewed).length};
        await ref.firestore.runTransaction(async tx=>{
          const now=(await tx.get(ref)).data();
          guard();assert(now?.status==='ready'&&now.rev===expected,conflict);
          tx.update(ref,{...progress,rev:expected+1,updated:stamp()});
          for(const [id,edit] of edits)tx.update(ref.collection('items').doc(id),{edit,rev:expected+1});
        });
        guard();version=expected+1;position=pos;
        for(const [k,n] of dirty)if(n<=upto)dirty.delete(k);
        failed=false;
      }
      if(active)indicator('ok',new Date());
    }
    function flush(){
      clearTimeout(timer);
      if(!pending&&dirty.size)pending=save().catch(e=>{
        failed=true;
        const msg=message(e);
        if(active)indicator('error',msg);
        throw Error(msg);
      }).finally(()=>{pending=null;});
      return pending||Promise.resolve();
    }
    return {mark,flush,warn:()=>failed||!!dirty.size||!!pending,leaving:()=>flush().catch(()=>{}),
      stop(){active=false;clearTimeout(timer);dirty.clear();}};
  }
  return {head,items,saver,picture,check:guard,id:ref.id,
    verify:()=>requestAdmission(ref,guard,version,'verifying')};
}

async function requestAdmission(ref,check,version,action){
  const uid=ref.parent.parent.id,paper=ref.id;
  const job=ref.firestore.collection('examAdmissions').doc(uid+'~'+paper);
  await ref.firestore.runTransaction(async tx=>{
    const d=(await tx.get(ref)).data();
    check();assert(d?.rev===version,conflict);
    const rev=d.rev+1;
    if(action==='cancel'){
      assert(['verifying','registering'].includes(d.status),conflict);
      tx.delete(job);
      tx.update(ref,{status:'ready',rev,updated:stamp()});
      return;
    }
    assert(d.status==='ready'&&d.done===d.count,conflict);
    const consent=action==='registering';
    if(consent)assert(d.result?.ok&&d.result.rev===d.rev,conflict);
    tx.set(job,{uid,paper,rev,action,consent,state:'queued',submitted:stamp()});
    tx.update(ref,{status:action,rev,updated:stamp()});
  });
}

async function transition(ref,check,from,to,revision){
  await ref.firestore.runTransaction(async tx=>{
    const d=(await tx.get(ref)).data();
    check();assert(d?.status===from&&d.rev===revision,conflict);
    tx.update(ref,{rev:d.rev+1,status:to,updated:stamp()});
  });
}
async function purge(ref,check,head){
  if(head.status!=='deleting')await transition(ref,check,head.status,'deleting',head.rev);
  for(const name of ['crops','items']){
    for(;;){
      check();
      const rows=await read(ref.collection(name).limit(name==='crops'?10:50));
      if(rows.empty)break;
      const batch=ref.firestore.batch();
      rows.forEach(r=>batch.delete(r.ref));check();await batch.commit();
    }
  }
  check();await ref.delete();
}

async function upload(ref,check,data,post,progress){
  const {job,meta,items,pos}=data;
  const prior=await read(ref);
  check();
  if(prior.exists)assert(prior.data().status==='uploading',conflict);
  else await ref.set({v:1,sid:meta.sid,source:meta.source,year:meta.year,count:items.length,
    pos,number:items[pos].draft.number,done:items.filter(i=>i.draft.reviewed).length,
    status:'uploading',rev:1,updated:stamp()});
  const sent=new Set();
  let batch=ref.firestore.batch(),pending=0,size=0;
  async function push(dest,fields,length){
    check();batch.set(dest,fields);pending++;size+=length;
    if(size>3000000||pending>=25){
      await batch.commit();batch=ref.firestore.batch();pending=size=0;
    }
  }
  for(let i=0;i<items.length;i++){
    check();progress(i+1,items.length);
    const {draft,original,regions,raw,rawAnswer,shared,labels,notes,ox}=items[i];
    const base=encode({original,regions,raw,rawAnswer,shared,labels,notes,ox},600000);
    const edit=encode(validDraft(draft,original),300000);
    await push(ref.collection('items').doc(itemId(i)),{base,edit,rev:1},bytes(base).length+bytes(edit).length);
    for(const r of regions){
      if(sent.has(r.index))continue;
      sent.add(r.index);
      check();
      const {webp}=await post('exam-slice',{job,index:r.index});
      await push(ref.collection('crops').doc(cropId(r.index)),{webp:firebase.firestore.Blob.fromBase64String(webp)},webp.length);
    }
  }
  check();if(pending)await batch.commit();
  await transition(ref,check,'uploading','ready',1);
}

export function setupAccount({$,el,btn,notice,api,local,post,subject,title,refreshShelf,open,revoke}){
  const panel=$('accountShelf'),rows=$('accountRows'),info=$('accountInfo'),login=$('examLogin');
  const tell=(msg,level='')=>notice('accountStatus',msg,level);
  let auth,db,roleStop,stop,account,epoch=0,busy=false;
  window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue='';}});
  function reset(){
    $('admitConfirm').close();$('admitReport').textContent='';$('admitCommit').onclick=null;
    epoch++;roleStop?.();stop?.();roleStop=stop=account=null;revoke();
    panel.hidden=true;rows.replaceChildren();info.textContent='';tell('');
    refreshShelf();
  }
  function disconnected(reason=''){
    reset();
    panel.hidden=false;login.hidden=!local;
    login.textContent=auth?.currentUser?'연결 해제':'관리자 계정 연결';
    info.textContent=local?'다른 PC나 태블릿에서 이어서 검토하려면 Google 관리자 계정을 연결하고 시험지별로 동기화를 선택하세요.':'계정 검토함 연결 대기 중';
    if(reason)tell(reason,'bad');
  }
  function watch(user){
    const run=epoch,uid=user.uid;
    const check=()=>{
      assert(run===epoch&&auth.currentUser?.uid===uid&&(local||api.state.admin),'관리자 계정을 다시 확인하세요.');
    };
    const papers=db.collection('examReviews').doc(uid).collection('papers');
    info.textContent='계정 검토함을 확인하고 있습니다…';
    const fail=e=>{if(run===epoch)disconnected(message(e));};
    ownerKey(uid).then(owner=>{
      check();
      const session={uid,owner,papers,check,heads:new Map()};
      stop=papers.onSnapshot({includeMetadataChanges:true},snap=>{
        if(run!==epoch||snap.metadata.hasPendingWrites||snap.metadata.fromCache)return;
        account=session;
        const docs=[...snap.docs].sort((a,b)=>b.data().updated.toMillis()-a.data().updated.toMillis());
        session.heads=new Map(docs.map(r=>[r.id,r.data()]));
        rows.replaceChildren(...docs.map(r=>accountRow(session,r.ref,r.data())));
        info.textContent=(user.email||'관리자')+' · '+(docs.length?'시험지 '+docs.length+'건 · 기기를 바꾸기 전에 계정 저장을 확인하세요.':
          local?'문항 검토 단계의 시험지를 이 PC에서 선택하세요.':'동기화된 시험지가 없습니다. 원본 PC의 문항 관리에서 계정 동기화를 선택하세요.');
        refreshShelf();
      },fail);
    }).catch(fail);
  }
  async function connect(){
    if(!auth){
      const app=firebase.initializeApp(await post('exam-config'),'exam-review');
      db=app.firestore();auth=app.auth();
      auth.languageCode='ko';
      await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
      auth.onAuthStateChanged(user=>{
        disconnected();
        if(!user)return;
        info.textContent='관리자 권한을 확인하고 있습니다…';
        const run=epoch;
        roleStop=db.doc('admins/'+user.uid).onSnapshot({includeMetadataChanges:true},snapshot=>{
          if(run!==epoch||snapshot.metadata.fromCache)return;
          if(snapshot.data()?.active!==true)return disconnected('등록된 관리자 계정으로 연결하세요.');
          if(!stop)watch(user);
        },e=>{if(run===epoch)disconnected(message(e));});
      });
    }
    if(auth.currentUser)await auth.signOut();
    else await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  }
  login.onclick=async()=>{
    login.disabled=true;
    try{await connect();}catch(e){tell(message(e),'bad');}
    finally{login.disabled=false;}
  };
  function start(){
    disconnected();
    if(!local){
      auth=api.auth;db=api.db;
      watch(auth.currentUser);
    }
  }

  async function act(session,fn){
    if(busy)return;
    busy=true;
    panel.inert=$('examShelf').inert=$('exam').disabled=true;
    tell('');
    try{session.check();await fn(session);}
    catch(e){if(account===session)tell(message(e),'bad');}
    finally{
      panel.inert=$('examShelf').inert=$('exam').disabled=busy=false;
      refreshShelf();
    }
  }
  function accountRow(session,ref,head){
    const row=el('div',null,'draft'),desc=el('div'),tools=el('div',null,'tools');
    const stage={ready:head.number+'번 문항',uploading:'전송 미완료 · 원본 PC에서 재시도',
      verifying:'시험지 검증 요청됨',registering:'문항집 등록 요청됨',registered:'표준 문항집 등록 완료',
      frozen:'원본 PC에서 가져오기 진행 중',deleting:'삭제 미완료'}[head.status];
    const when=head.updated.toDate().toLocaleString('ko-KR',{dateStyle:'medium',timeStyle:'short'});
    const s=subject(head.sid);
    desc.append(el('strong',head.source),el('small',[s?title(s):head.sid,head.year&&head.year+'년',stage,when].filter(Boolean).join(' · ')));
    const meter=el('div',null,'meter'),bar=el('progress');
    bar.max=head.count;bar.value=head.done;bar.setAttribute('aria-label','계정 검토 완료');
    meter.append(bar,el('span',head.done+' / '+head.count+'문항'));
    const result=head.result?.rev===head.rev?head.result:null;
    if(['verifying','registering'].includes(head.status)){
      desc.append(el('small','미니PC가 처리를 시작하기 전까지 대기를 취소할 수 있습니다. 창을 닫아도 됩니다. 미니PC가 연결되면 처리 후 여기에 결과를 표시합니다.'));
      tools.append(btn('대기 취소',()=>act(session,async({check})=>{
        try{await requestAdmission(ref,check,head.rev,'cancel');}
        catch(e){if(e.code!=='permission-denied')throw e;tell('이미 처리를 시작했거나 권한이 변경됐습니다. 처리 결과를 확인하세요.','warn');}
      })));
      row.append(desc,meter,tools);return row;
    }
    if(head.status==='registered'){
      desc.append(el('small',result.documentId+' · 미니PC에 등록했습니다. 공개 배포는 별도입니다.'));
      tools.append(btn('완료 기록 지우기',()=>act(session,async({check})=>{
        if(confirm('등록된 문항은 유지하고 검토함의 완료 기록만 지울까요?'))await purge(ref,check,head);
      })));
      row.append(desc,meter,tools);return row;
    }
    const issue=result?.error?.match(/(?:^|\s)(\d+)번/);
    if(head.status==='ready'&&result?.error){
      desc.append(el('small','처리 실패 · '+result.error,'admitError'));
      if(issue)tools.append(btn(issue[1]+'번 문항 확인',()=>act(session,async({check})=>{
        const data=await load(ref,check);
        check();
        const index=data.items.findIndex(r=>String(r.draft.number)===issue[1]);
        if(index<0||head.rev!==data.head.rev)throw Error('검토 내용이 바뀌었습니다. 목록을 새로고침해 주세요.');
        await open({...remoteSession(ref,check,data.head,data.items),issueIndex:index});
      }),'primary'));
    }
    if(head.status==='ready'&&result?.ok){
      desc.append(el('small','시험지 검증 통과 · '+result.pages+'쪽 · '+result.count+'문항','admitSuccess'));
      tools.append(btn('등록 내용 확인',()=>confirmAdmission(session,ref,head),'primary'));
    }
    tools.append(btn(head.status==='deleting'?'삭제 재시도':'계정 사본 삭제',()=>act(session,async({check})=>{
      if(!confirm('「'+head.source+'」의 계정 사본과 검토 이미지를 삭제할까요? 계정에서 수정한 내용은 복구할 수 없습니다. 원본 PC의 동기화 시작 전 사본은 유지됩니다.'))return;
      await purge(ref,check,head);
    }),'small'));
    if(head.status==='ready')tools.append(btn('이어서 검토',()=>act(session,async({check})=>{
      tell('검토 내용을 불러오고 있습니다…');
      const data=await load(ref,check);
      check();tell('');await open(remoteSession(ref,check,data.head,data.items));
    }),result?.ok?'':'primary'));
    row.append(desc,meter,tools);return row;
  }
  function confirmAdmission(session,ref,head){
    const {documentId,count,graded,written,ox,pages}=head.result;
    $('admitReport').textContent=head.source+' · '+documentId+' · '+pages+'쪽\n전체 '+count+
      '문항 · 자동 채점 '+graded+' · 주관식 '+written+' · O/X '+ox+' · 채점 보류 '+(count-graded-written-ox);
    const dialog=$('admitConfirm'),consent=$('admitConsent'),commit=$('admitCommit');
    consent.checked=false;commit.disabled=true;
    consent.onchange=()=>{commit.disabled=!consent.checked;};
    $('admitCancel').onclick=()=>dialog.close();
    commit.onclick=()=>{
      if(!consent.checked)return;
      dialog.close();
      act(session,({check})=>requestAdmission(ref,check,head.rev,'registering'));
    };
    dialog.showModal();
  }
  async function share(session,d){
    const {check,papers,uid}=session;
    if(!confirm('「'+d.source+'」의 문항, 검토 기록과 선택한 원문 영역 이미지를 연결한 관리자 계정에 저장합니다. 개인정보가 없는지 확인하세요. PDF는 이 PC에만 남습니다. 동기화를 시작할까요?'))return;
    tell('원문과 검토본을 대조하고 있습니다…');
    await read(papers.limit(1));check();
    const data=await post('exam-share',{id:d.id,rev:d.rev,uid});
    try{
      check();
      await upload(papers.doc(data.channel),check,data,post,(n,total)=>tell('검토본 전송 중 · '+n+' / '+total+'문항'));
      check();tell('동기화했습니다. 같은 계정의 검토함에서 이어서 검토하세요.','ok');
    }finally{await post('exam-discard',{job:data.job}).catch(()=>{});}
  }
  async function take(session,d){
    const {papers,check,uid}=session,ref=papers.doc(d.channel);
    if(!confirm('다른 기기에서 저장 후 닫았는지 확인하세요. 최신 검토본을 이 PC로 가져오고 계정 사본을 삭제할까요?'))return;
    const current=(await read(ref)).data();
    check();
    assert(['ready','frozen'].includes(current?.status),conflict);
    tell('계정 검토본을 원본과 대조하고 있습니다…');
    if(current.status==='ready')await transition(ref,check,'ready','frozen',current.rev);
    const {head,items}=await load(ref,check,'frozen');
    check();
    await post('exam-take',{id:d.id,uid,channel:d.channel,result:{edits:items.map(i=>i.draft),pos:head.pos}});
    try{
      await purge(ref,check,head);
      check();tell('이 PC에 저장했습니다. 이어서 검토를 눌러 시험지 검증과 등록을 진행하세요.','ok');
    }catch{
      if(session===account)tell('이 PC에 저장했습니다. 계정 사본 삭제를 다시 시도하세요.','warn');
    }
  }
  function localActions(d,buttons){
    const s=account;
    if(!d.channel){
      if(s&&d.step===2)buttons.append(btn('계정 동기화',()=>act(s,()=>share(s,d))));
      return;
    }
    if(!s||s.owner!==d.owner){
      buttons.append(el('small','동기화를 시작한 관리자 계정으로 연결하세요.'));return;
    }
    const head=s.heads.get(d.channel);
    if(head?.status==='uploading'){
      buttons.append(btn('전송 재시도',()=>act(s,()=>share(s,d))));
    }else if(head?.status==='ready'||head?.status==='frozen'){
      buttons.append(btn('PC로 가져오기',()=>act(s,()=>take(s,d)),'primary'));
    }else if(!head){
      buttons.append(btn('PC 사본 복원',()=>act(s,async({check,papers,uid})=>{
        if(!confirm('계정에 시험지가 없습니다. 동기화를 시작하기 전의 PC 사본으로 돌아갈까요?'))return;
        const result=await read(papers.doc(d.channel));check();assert(!result.exists,conflict);
        await post('exam-unlink',{id:d.id,channel:d.channel,uid});
      })));
    }else buttons.append(el('small',head.status==='deleting'?'계정 사본을 삭제 중입니다.':'계정 검토함에서 처리 중입니다.'));
  }
  return {start,reset,localActions};
}
