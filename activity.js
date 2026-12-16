/* Private account activity. Resolve replies through my own post IDs, without
   ever exposing another user's owner document or storing a UID on a comment. */
(()=>{
  'use strict';
  const $=id=>document.getElementById(id),api=window.SCHContent,talk=window.SCHDiscussion;
  if(!$('accountHome')||!talk)return;
  const account=$('accountDialog'),tabs=[...account.querySelectorAll('.account-tabs button')];
  let user='',generation=0,stop=[],reads=null,owners=null,parts=[],failed=false,toastTimer;
  let received=[],previous=null,writing=false,creditSignature=null;
  const postQuery=()=>api.db.collection('talkPosts');
  const receipts=()=>api.db.collection('talkReads/'+user+'/items');
  const text=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;return node;};
  const byDate=(a,b)=>b.at.toMillis()-a.at.toMillis();
  const unread=r=>reads&&!reads.has(r.id);

  function showTab(id){
    for(const b of tabs){
      const panel=$(b.getAttribute('aria-controls'));
      panel.hidden=panel.id!==id;
      b.setAttribute('aria-pressed',String(!panel.hidden));
    }
    $('activityNotice').hidden=true;
    account.scrollTop=0;
  }
  for(const b of tabs)b.onclick=()=>showTab(b.getAttribute('aria-controls'));
  $('openAccount').addEventListener('click',()=>showTab('accountHome'));
  function badge(){
    const n=Number($('reportUnread').textContent)+Number($('replyUnread').textContent);
    $('accountBadge').hidden=!n;
    $('accountBadge').textContent=n?(n>99?'99+':String(n)):'';
    const label=n?'내 계정, 새 알림 '+n+'개':'내 계정';
    $('openAccount').setAttribute('aria-label',label);$('openAccount').title=label;
  }
  window.addEventListener('sch:report-badge',badge);
  function dismiss(){clearTimeout(toastTimer);$('replyToast').hidden=true;}
  $('dismissReply').onclick=dismiss;
  $('viewReplies').onclick=()=>{
    dismiss();if(!account.open)$('openAccount').click();
    showTab('replyInbox');$('readReplies').focus({preventScroll:true});
  };
  async function markRead(list){
    if(!user||!reads||!list.length)return;
    const run=generation,ref=receipts();
    try{
      // Two authorization lookups per reply, within the rules budget for a batch.
      for(let i=0;i<list.length&&run===generation;i+=8){
        const batch=api.db.batch();
        for(const r of list.slice(i,i+8))batch.set(ref.doc(r.id),{seen:true});
        await batch.commit();
      }
    }catch{
      if(run!==generation)return;
      $('activityNotice').textContent='읽음 상태를 저장하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.';
      $('activityNotice').hidden=false;
    }
  }
  $('readReplies').onclick=async()=>{
    if(writing)return;
    const run=generation;
    writing=true;$('readReplies').disabled=true;
    await markRead(received.filter(unread));
    if(run===generation){writing=false;$('readReplies').disabled=false;}
  };
  function row(r,inbox){
    const q=api.questions.get(r.thread),box=document.createElement('article');
    box.className='activity-row';
    const b=document.createElement('button');b.type='button';
    const heading=document.createElement('span');
    if(inbox&&unread(r))heading.append(text('b','새 답글'));
    const author=inbox?(r.author||'익명'):(r.reply?'답글':'댓글')+(r.author?'':' · 익명');
    heading.append(text('strong',author),text('time',talk.when(r)));
    b.append(heading,talk.messageText(r,'feed-text'));
    if(r.photo)b.append(text('small','사진 첨부'));
    b.onclick=()=>{
      if(inbox&&unread(r))markRead([r]);
      talk.open(q,r.id);
    };
    const link=text('a',window.SCHSubjects.number(q)+'번 · '+q.source+' →');
    link.href='index.html?'+new URLSearchParams({subject:q.sid,question:q.no,comment:r.id});
    box.append(b,link);return box;
  }
  function draw(){
    const ownReady=owners&&parts.every(p=>p.mine);
    const mine=ownReady?parts.flatMap(p=>p.mine).sort(byDate):[];
    const allReady=ownReady&&reads&&parts.every(p=>p.replies);
    received=allReady?parts.flatMap(p=>p.replies).filter(r=>!owners.has(r.id)).sort(byDate):[];
    const n=received.filter(unread).length;
    $('replyUnread').textContent=n?String(n):'';$('replyUnread').hidden=!n;
    $('readReplies').hidden=!n;badge();
    if(allReady){
      if(previous&&received.some(r=>unread(r)&&!previous.has(r.id))){
        dismiss();$('replyToast').hidden=false;toastTimer=setTimeout(dismiss,8000);
      }
      previous=new Set(received.map(r=>r.id));
    }
    if(!n)dismiss();
    if(ownReady){
      const keys=mine.map(r=>r.id),signature=keys.join(',');
      if(creditSignature!==signature){creditSignature=signature;talk.commentCredits(user,keys);}
    }
    function render(id,items,ready,inbox){
      const holder=$(id);
      const message=!user?'내 정보에서 Google로 로그인해 주세요.':failed?'내역을 불러오지 못했습니다. 연결을 확인해 주세요.':
        !ready?'불러오는 중…':inbox?'아직 받은 답글이 없습니다.':'아직 작성한 댓글이 없습니다.';
      if(!items.length){holder.replaceChildren(text('p',message));return;}
      holder.replaceChildren();
      let index=0;
      function more(){
        const end=Math.min(index+25,items.length);
        for(;index<end;index++)holder.append(row(items[index],inbox));
        if(index<items.length){
          const b=text('button','더 보기');b.type='button';b.onclick=()=>{b.remove();more();};holder.append(b);
        }
      }
      more();
    }
    render('replyList',received,allReady,true);render('myComments',mine,ownReady,false);
  }
  let suspended=false;
  function subscribe(force=false){
    const next=api.state.user?.uid||'';
    if(!force&&next===user)return;
    const run=++generation;
    stop.forEach(f=>f());stop=[];parts=[];reads=owners=previous=creditSignature=null;
    if(!suspended||user!==next){dismiss();showTab('accountHome');}
    suspended=false;failed=writing=false;user=next;
    $('readReplies').disabled=false;$('earningHelp').hidden=!user;
    draw();
    if(!user||!api.db)return;
    const current=()=>generation===run&&api.auth?.currentUser?.uid===user;
    const error=()=>{if(current()){failed=true;draw();}};
    function listen(query,receive){
      return query.onSnapshot({includeMetadataChanges:true},snap=>{
        if(current()&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)receive(snap);
      },error);
    }
    const rows=s=>s.docs.map(d=>({...d.data(),id:d.id})).filter(r=>!r.deleted&&api.questions.has(r.thread));
    function part(ids){
      const p={ids};
      const own=postQuery().where(firebase.firestore.FieldPath.documentId(),'in',ids).limit(30);
      const ownStop=listen(own,s=>{p.mine=rows(s);draw();});
      const replies=postQuery().where('reply','in',ids).limit(60);
      function page(after,update){
        let tail,below,head,edge,closed=false;
        const off=listen(after?replies.startAfter(after):replies,s=>{
          if(closed)return;
          head=rows(s);
          const last=s.size===60?s.docs.at(-1):null;
          if(last&&last.id===edge){if(below)update(head.concat(below));return;}
          tail?.();below=null;edge=last?.id;
          if(!last)update(head);
          else tail=page(last,list=>{below=list;update(head.concat(list));});
        });
        return ()=>{closed=true;off();tail?.();};
      }
      const replyStop=page(null,list=>{p.replies=list;draw();});
      p.close=()=>{ownStop();replyStop();};
      return p;
    }
    stop.push(listen(receipts(),s=>{reads=new Set(s.docs.map(d=>d.id));draw();}));
    stop.push(listen(api.db.collection('talkOwners').where('uid','==',user),s=>{
      // Ownership is immutable. Reuse subscriptions for completed batches.
      owners??=new Set();
      for(const d of s.docs)owners.add(d.id);
      const ids=[...owners];
      for(let i=0;i<ids.length;i+=30){
        const j=i/30,chunk=ids.slice(i,i+30);
        if(parts[j]?.ids.length===chunk.length)continue;
        parts[j]?.close();parts[j]=part(chunk);
      }
      draw();
    }));
    stop.push(()=>parts.forEach(p=>p.close()));
  }
  window.addEventListener('sch:sync-paused',()=>{
    if(!user||writing)return;
    suspended=true;++generation;stop.forEach(f=>f());stop=[];
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&suspended)subscribe(true);});
  window.addEventListener('online',()=>{if(failed&&!document.hidden)subscribe(true);});
  window.addEventListener('sch:content-state',()=>subscribe());
  subscribe(true);
})();
