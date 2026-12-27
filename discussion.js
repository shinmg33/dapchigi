/* Question discussion. No authentication identifiers are rendered in a post. */
(() => {
  'use strict';
  const api=window.SCHContent, groups=window.SCHSubjects, media=window.SCHMedia;
  const $=s=>document.getElementById(s);
  if(!$('communityOpen'))return;
  const key=q=>q.sid+'~'+q.no;
  const title=id=>groups.subjects.find(s=>s.id===id)?.title.split(' (')[0] || '';
  const label=q=>title(groups.viewId(q.sid))+' '+groups.number(q)+'번';
  const stamp=()=>firebase.firestore.FieldValue.serverTimestamp();
  const emotes=Object.freeze({
  "peepoHappy": "01F6RC8C1G0003SBEQ3QZTEE99/2x",
  "peepoSad": "01FAJVVKXG00093YGWG35VAPNZ/2x",
  "peepoShy": "01GK4EW2AG0004SH49XX2J74KJ/2x_static",
  "peepoLove": "01F6NPP6YG00013ACMMJP3W06V/2x",
  "peepoHey": "01F6NMMEER00015NVG2J8ZH77N/2x_static",
  "peepoClap": "01F6NET6G00009JYTB75QDKV1S/2x_static",
  "peepoThink": "01F84YS0W80006DA4ATKNFKPV0/2x",
  "peepoComfy": "01FAJRZBRR0002R979W3KES4A1/2x_static",
  "PepeHands": "01F010G3WG0007E4VV006YKSKP/2x",
  "PepeLaugh": "01F6Q76NN80005589X3BDK9CN1/2x_static",
  "Pepega": "01EZTD6KQ800012PTN006Q50PV/2x",
  "monkaS": "01F78CHJ2G0005TDSTZFBDGMK4/2x",
  "monkaW": "01F6NPHCN0000BEKN8ZXWQNSDC/2x",
  "monkaHmm": "01F6Q5GT1000015Y8FNQB5ZCD8/2x",
  "Madge": "01F6ASPNM00009TPCEMWQTT4XX/2x",
  "Sadge": "01EZPG1FN80001SNAW00ADK2DY/2x",
  "FeelsStrongMan": "01F604RDP8000B1Q26TYT3H5PQ/2x",
  "FeelsDankMan": "01GB9W8JN80004CKF2H1TWA99H/2x",
  "pepeJAM": "01EZY967K0000CYST6006V20T8/2x_static",
  "pepeD": "01F2ZWD6CR000DSBG200DM9SGM/2x_static",
  "Prayge": "01F6NACCD80006SZ7ZW5FMWKWK/2x",
  "Bedge": "01F6MXJD8R000F76KNAAV5HDGD/2x",
  "Susge": "01F6S7PENR0008HT14D95H43BY/2x",
  "Okayge": "01F7GJ0N4R00074A83FVHRDMDB/2x",
  "Clueless": "01F6T8NM9R0007M5BTFWSP1YSJ/2x",
  "Aware": "01FFWH9WV80000JT8GHDKHJNZC/2x_static",
  "COPIUM": "01F6ME7ADR0000WDA7ERT9H30R/2x_static",
  "NODDERS": "01F6MDFCSR0000WDA7ERT623YT/2x_static",
  "PauseChamp": "01F6N2GFVR000F76KNAAVCSDGX/2x",
  "KEKW": "01F61B1440000991F7SWQNMVX7/2x",
  "OMEGALUL": "01F00Z3A9G0007E4VV006YKSK9/2x",
  "LULW": "01F22WE74G000F9Q0G00A2DE8N/2x",
  "PogU": "01F6M3N17G000B5V5G2M2RYJN7/2x",
  "POGGERS": "01F6P0803G000898NRWSAKGYXT/2x",
  "GIGACHAD": "01F6MZGCNG000255K4X1K7NTHR/2x_static",
  "5Head": "01F6NPFQXG000AAS5FM9Q6GVCC/2x",
  "catJAM": "01F6MQ33FG000FFJ97ZB8MWV52/2x_static",
  "EZ": "01F9FS6EEG0006XXD6DX0K9Y04/2x",
  "Clap": "01F6NE9AER000CKKT9BSDYGT0J/2x_static",
  "HUH": "01FKKW7C1G0008TM5NY9QEFEDW/2x_static",
  "TrollDespair": "01EZPGMA6G00047EF100A1SBTF/2x",
  "YEP": "01F6PPENA80002RDNAW6F35V4X/2x",
  "peepoStudy": "01HBWX0NJR0001YV9TYNC553SC/2x",
  "peepoWrite": "01FDFQYNPG000CRRR5NK0H2H25/2x_static",
  "peepoRead": "01FTKWGXY00009FNT3YE402PRH/2x_static",
  "peepoNotes": "01F6SFQDAR00084KDG590SKXC4/2x",
  "peepoCoffee": "01F6MAWT78000B5V5G2M2MJBDY/2x_static",
  "peepoTea": "01FCGR0HN00001A3QAR5SE6WP8/2x_static",
  "peepoSleep": "01F640EPQG0003B9G1Z40HFHWQ/2x_static",
  "peepoCry": "01FC93557G000865A5YMK9D4S2/2x_static",
  "peepoSweat": "01FCGQ45EG0008XKZT17QKXB47/2x_static",
  "peepoPanic": "01GJTY7VY8000AXQX83F1Y557T/2x",
  "peepoYay": "01FFJE496R0007P57XYW0BHR9M/2x_static",
  "peepoHeart": "01G1CBC8J8000FJMA6W3D3GDAZ/2x",
  "peepoFlower": "01F6VB74900002K1FKHYTFQYXA/2x",
  "peepoPat": "01F6N7ZY4000052X5637DG0KTC/2x_static",
  "peepoHug": "01GKC1A90R000DNQJZSNHW7SQA/2x_static",
  "peepoDance": "01FA848H4R000406QJFVPHE25S/2x_static",
  "peepoRun": "01F6Q045KR0005589X3BDQHRAY/2x_static",
  "peepoCheer": "01GFKMBAHG0007SC7A230SCCYX/2x_static",
  "peepoCool": "01F75FAZP8000F17N8G1SB2VDG/2x",
  "peepoBye": "01F6Q09DJR00015Y8FNQBDEPQK/2x_static",
  "peepoTalk": "01GAFVGT4R00000RRDBCNCTSPH/2x_static",
  "peepoGiggles": "01F6NTA4X80007X1R6PNS21T6E/2x_static",
  "peepoShrug": "01FBPKRJA800009CEJWPSC9Y52/2x",
  "peepoRain": "01F623JTPG0007YWX0KMRQG4JW/2x_static",
  "peepoWink": "01FCGRBK5G0001A3QAR5SE6WRD/2x_static",
  "peepoPizza": "01F6SFKM7R0007A0569XY0Q8SD/2x_static",
  "peepoCookie": "01GKSHTZBR000865GN6AY3WDEF/2x_static",
  "peepoJuice": "01FENEEWK0000EM7RFQAJ79BV5/2x_static",
  "peepoPopcorn": "01FB19MF9G000C0Z8TR69HN9RP/2x_static",
  "peepoBored": "01FCGNA6YR0009035XEZ39B12Y/2x"
});
  function make(tag,cls,text){
    const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;
  }
  function button(text,click,cls){
    const el=make('button',cls,text);el.type='button';el.onclick=click;return el;
  }
  function modal(name,cls,html){
    const box=make('dialog','content-dialog talk-modal '+cls);box.setAttribute('aria-labelledby',name);
    // Only static UI is passed here. Remote text is always a text node.
    box.innerHTML=html;document.body.append(box);return box;
  }
  const talk=modal('discussionHeading','discussion',[
    '<header><button id="talkBack" hidden>게시판</button><h2 id="discussionHeading">과목별 게시판</h2><button id="talkClose">닫기</button></header>',
    '<div id="talkLogin" hidden><h3>로그인하고 함께 공부하세요</h3><p>Google 계정으로 로그인한 이용자끼리 기출 문제와 풀이를 나눕니다.</p><button id="talkSignIn" class="talk-primary">Google로 로그인</button></div>',
    '<div id="talkMain" hidden><div id="feedTools"><label>과목 <select id="talkSubject"></select></label><button id="feedRefresh">새로고침</button><p>댓글을 누르면 해당 문제가 열립니다.</p></div>',
    '<section id="threadHead"><strong id="threadLabel"></strong><p id="threadStem"></p><button id="jumpComposer">댓글 쓰기</button></section>',
    '<div class="discussion-controls"><h3 id="talkTotal">최근 댓글</h3><div id="talkSort"><button id="oldest">등록순</button><button id="newest">최신순</button><button id="talkRefresh">새로고침</button></div></div>',
    '<p id="talkLoading" role="status"></p><div id="talkRows"></div><button id="moreTalk" hidden>더 보기</button>',
    '<form id="composer"><div id="replyBar" hidden><span id="replyTarget"></span><button id="replyCancel" type="button">답글 취소</button></div>',
    '<div class="who"><button type="button" id="talkName">아이디 만들기</button><label><input type="checkbox" id="talkAnonymous"> 익명</label><button type="button" id="wideComposer" aria-expanded="false">넓게 쓰기</button></div>',
    '<div id="talkBody" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="댓글 내용" aria-describedby="talkLength" data-placeholder="이 문제에 대해 질문하거나 풀이를 남겨 보세요."></div><span id="talkLength">0 / 2,000</span>',
    '<div id="talkPreview" hidden><img alt="전송할 사진"><button type="button" id="talkRedraw">다시 표시</button><button id="talkDetach" type="button">사진 제거</button></div>',
    '<button type="button" id="removeEmote" hidden>이모티콘 제거</button><div id="stickers" hidden></div><div class="composer-actions"><button type="button" id="toggleEmotes" aria-expanded="false" aria-controls="stickers">이모티콘</button><button type="button" id="talkUpload">사진</button><input type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" hidden id="talkFile"><button type="button" id="talkPicture" title="문제 그림에 표시">그림에 표시</button><button type="submit" id="talkSend" class="talk-primary">등록</button></div>',
    '<p id="talkPrivacy">다른 이용자에게 보입니다. 환자 정보와 개인정보를 올리지 마세요.</p></form></div>',
    '<p id="talkNotice" role="status"></p>'
  ].join(''));
  const create=modal('chooseTitle','choose-name',[
    '<header><h2 id="chooseTitle">커뮤니티 아이디 만들기</h2><button id="cancelName">취소</button></header>',
    '<form id="handleForm"><p>커뮤니티 아이디가 제보 닉네임으로도 쓰여요. 제보가 반영되면 해설 끝에 닉네임이 공개돼요. 개인정보는 넣지 마세요.</p>',
    '<label>아이디<input id="handle" type="text" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="handleStatus" required placeholder="한글·영문·숫자·밑줄 2~16자"></label>',
    '<p role="status" id="handleStatus"></p>',
    '<label class="confirm-handle"><input id="handleCheck" type="checkbox" required> 등록 후 변경할 수 없음을 확인했습니다.</label>',
    '<button type="submit" class="talk-primary" id="registerHandle">이 아이디로 등록</button></form>'
  ].join(''));
  const area=$('talkBody'), subject=$('talkSubject');
  subject.add(new Option('전체 과목',''));
  for(const s of groups.subjects)subject.add(new Option(title(s.id),s.id));
  const posts=()=>api.db.collection('talkPosts');
  let caret,unwatch,creditKeys=null,commentCredits=null,inventory=null,buying=false;
  let uid='',ready=false,handle='',stopProfile,question,reply='',imageData='',order='desc';
  const params=window.SCHFeatures?.params||new URLSearchParams(location.search);
  let target=params.get('comment'), targetThread=params.get('subject')+'~'+params.get('question');
  let targetId=/^[a-zA-Z0-9]{20}$/.test(target||'')?target:'';
  let wide=false;
  const boardKey='sch.community.board';
  try{subject.value=sessionStorage.getItem(boardKey)||'';if(subject.selectedIndex<0)subject.selectedIndex=0;}catch{}
  let rows=[],mine=new Set(),votes=new Map(),cursor=null,run=0,session=0,busy=false;
  const notice=msg=>{$('talkNotice').textContent=msg;};
  const logged=()=>uid && api.state.user?.uid===uid && api.auth?.currentUser?.uid===uid;
  const err=e=>!navigator.onLine?'인터넷 연결을 확인해 주세요.':e.code==='permission-denied'?'요청이 처리되지 않았습니다. 계정과 글 상태를 확인해 주세요.':e.code==='failed-precondition'?'목록을 준비하고 있습니다. 잠시 후 다시 시도해 주세요.':'잠시 후 다시 시도해 주세요.';
  const current=n=>n===run && talk.open && logged();
  // Watch only questions near the viewport, including replies but not soft-deleted posts.
  const cards=$('list'),nearby=new Set(),counts=new Map();
  // A live query costs at least one read even for a question with no replies.
  // Keep one stable subscription per nearby set of 20 questions while browsing.
  const commentGroups=new Map(),watchers=new Map(),dense=new Set();
  for(const subject of window.DAPCHIGI.subjects){
    for(let i=0;i<subject.items.length;i+=20){
      const block=subject.items.slice(i,i+20).map(q=>subject.id+'~'+q.no);
      for(const id of block)commentGroups.set(id,block);
    }
  }
  let countTimer;
  function showCount(card,n){
    const label=n?'댓글 '+n.toLocaleString('ko-KR')+'개':'댓글';
    const jump=card.querySelector('.comment-jump');
    jump.hidden=!n;
    jump.setAttribute('aria-label',label+' 바로가기');
    card.querySelector('.discuss-question').setAttribute('aria-label',label);
    for(const tally of card.querySelectorAll('.comment-tally')){
      tally.textContent=n?n.toLocaleString('ko-KR'):'';
      tally.hidden=!n;
    }
  }
  function updateCount(thread,n){
    const entry=counts.get(thread);
    if(!entry)return;
    entry.n=n;showCount(entry.card,n);
    if(talk.open&&question&&key(question)===thread){
      $('talkTotal').textContent='댓글 '+n;
      if($('moreTalk').hidden&&$('talkRows').childElementCount!==n){
        $('talkLoading').textContent='댓글이 변경되었습니다. 새로고침을 눌러 확인하세요.';
      }
    }
  }
  function watchGroup(ids){
    const group={};
    watchers.set(ids,group);
    group.stop=posts().where('thread','in',ids).limit(60).onSnapshot({includeMetadataChanges:true},s=>{
      if(watchers.get(ids)!==group||!logged()||s.metadata.fromCache||s.metadata.hasPendingWrites)return;
      // A busy block falls back to the paged query for visible threads only.
      if(s.size===60){
        dense.add(ids);group.stop();watchers.delete(ids);syncCounts();return;
      }
      const totals=group.totals=new Map(ids.map(id=>[id,0]));
      for(const doc of s.docs){
        const {thread,deleted}=doc.data();
        if(!deleted)totals.set(thread,totals.get(thread)+1);
      }
      for(const [thread,n] of totals)updateCount(thread,n);
    },()=>{
      if(watchers.get(ids)!==group)return;
      watchers.delete(ids);dense.add(ids);syncCounts();
    });
    return group;
  }
  function watchCount(thread,entry){
    const generation=session;
    const valid=()=>counts.get(thread)===entry&&generation===session&&logged();
    const query=posts().where('thread','==',thread).where('deleted','==',false).limit(60);
    // The rules cap each query at 60. Rebuild later pages only when their boundary moves.
    function page(after,base){
      let edge,tail,closed=false;
      const stop=(after?query.startAfter(after):query).onSnapshot({includeMetadataChanges:true},snap=>{
        if(closed||!valid()||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
        const last=snap.size===60?snap.docs.at(-1):null;
        if(last&&edge===last.id)return;
        tail?.();tail=null;edge=last?.id;
        if(last){tail=page(last,base+snap.size);return;}
        updateCount(thread,base+snap.size);
      },()=>{
        if(closed||!valid())return;
        entry.stop();counts.delete(thread);showCount(entry.card,0);
      });
      return ()=>{closed=true;stop();tail?.();};
    }
    return page(null,0);
  }
  function syncCounts(){
    const visible=new Map();
    if(logged()&&api.db&&!document.hidden){
      for(const card of nearby)if(card.isConnected)visible.set(key(card.dataset),card);
      const only=cards.firstElementChild;
      if(cards.childElementCount===1&&only.matches('.card'))visible.set(key(only.dataset),only);
    }
    for(const [thread,entry] of counts){
      if(!visible.has(thread)){entry.stop?.();counts.delete(thread);}
    }
    const wanted=new Set();
    for(const [thread,card] of visible){
      let entry=counts.get(thread);
      if(!entry){
        entry={card};counts.set(thread,entry);
      }else if(entry.card!==card){
        entry.card=card;showCount(card,entry.n);
      }
      const ids=commentGroups.get(thread);
      if(!ids||dense.has(ids)){
        entry.stop??=watchCount(thread,entry);
      }else{
        wanted.add(ids);
        const group=watchers.get(ids)||watchGroup(ids);
        if(group.totals&&entry.n===undefined)updateCount(thread,group.totals.get(thread));
      }
    }
    // Keep at most one adjacent group briefly for back-and-forth scrolling.
    const spare=visible.size&&[...watchers.keys()].reverse().find(ids=>!wanted.has(ids));
    for(const [ids,w] of watchers){
      if(wanted.has(ids)){clearTimeout(w.expire);w.expire=null;continue;}
      const release=()=>{
        if(watchers.get(ids)===w){w.stop();watchers.delete(ids);}
      };
      if(ids===spare)w.expire??=setTimeout(release,15000);
      else{clearTimeout(w.expire);release();}
    }
  }
  function scheduleCounts(){
    clearTimeout(countTimer);
    countTimer=setTimeout(syncCounts,100);
  }
  const observer=window.IntersectionObserver&&new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting&&target.isConnected)nearby.add(target);
      else nearby.delete(target);
    }
    scheduleCounts();
  },{rootMargin:'180px 0px'});
  new MutationObserver(records=>{
    for(const record of records){
      for(const card of record.removedNodes)if(card.matches?.('.card')){
        observer?.unobserve(card);nearby.delete(card);
      }
      for(const card of record.addedNodes)if(card.matches?.('.card')){
        if(observer)observer.observe(card);else nearby.add(card);
      }
    }
    scheduleCounts();
  }).observe(cards,{childList:true});
  for(const card of cards.querySelectorAll(':scope > .card')){
    if(observer)observer.observe(card);else nearby.add(card);
  }
  document.addEventListener('visibilitychange',scheduleCounts);
  window.addEventListener('online',scheduleCounts);
  let profileFailed=false;
  function profile(){
    window.dispatchEvent(new Event('sch:report-profile'));
    const box=$('communityProfile');
    box.replaceChildren();
    if(!uid)return;
    box.append(make('strong','','커뮤니티 아이디'));
    if(handle)box.append(make('span','',handle));
    else if(ready)box.append(button('아이디 만들기',askName));
    else box.append(make('span','','확인 중'));
    $('talkName').textContent=handle|| (ready?'아이디 만들기':'확인 중');
    $('talkName').disabled=!!handle || !ready;
    $('talkSend').disabled=busy||!ready;
  }
  const handleInput=$('handle'), confirmation=$('handleCheck');
  const normalizedName=()=>handleInput.value.trim().normalize('NFC');
  let registering=false;
  function nameError(name){
    if(!/^[가-힣a-zA-Z0-9_]{2,16}$/.test(name))return '한글·영문·숫자·밑줄로 2~16자를 입력해 주세요.';
    if(name==='관리자')return api.state.admin?'':'‘관리자’는 관리자 계정만 등록할 수 있습니다. 다른 아이디를 입력하거나 로그인 계정을 확인해 주세요.';
    if(/^(익명|anonymous)/i.test(name))return '익명으로 시작하는 아이디는 사용할 수 없습니다. 글을 쓸 때 익명을 선택할 수 있어요.';
    if(/^(운영자|관리자|admin|moderator|schlibrary)/i.test(name))return '운영진 명칭으로 시작하는 아이디는 사용할 수 없습니다.';
    return '';
  }
  function validateName(){
    const name=normalizedName(), error=nameError(name);
    const invalid=!!handleInput.value&&!!error;
    handleInput.setAttribute('aria-invalid',String(invalid));
    $('handleStatus').textContent=registering?'등록 중…':invalid?error:name==='관리자'?'관리자 권한이 확인되었습니다.':'';
    $('registerHandle').disabled=registering||!!error||!confirmation.checked;
    handleInput.readOnly=confirmation.disabled=registering;
    $('cancelName').textContent=registering?'닫기':'취소';
    return !error&&confirmation.checked;
  }
  function askName(){
    if(!logged()||!ready||handle||create.open)return;
    const reporting=$('reportDialog')?.open;
    $('chooseTitle').textContent=reporting?'제보 닉네임 만들기':'커뮤니티 아이디 만들기';
    $('registerHandle').textContent=reporting?'이 닉네임으로 등록':'이 아이디로 등록';
    if(!registering)$('handleForm').reset();
    validateName();create.showModal();handleInput.focus();
  }
  $('cancelName').onclick=()=>create.close();
  handleInput.oninput=()=>{confirmation.checked=false;validateName();};
  confirmation.onchange=validateName;
  $('handleForm').onsubmit=async e=>{
    e.preventDefault();
    if(!logged()||handle||!ready||registering||!validateName())return;
    const name=normalizedName(), user=uid, gen=session;
    if(!navigator.onLine){$('handleStatus').textContent='온라인에서 등록해 주세요.';return;}
    registering=true;validateName();
    try{
      const w=api.db.batch();
      w.set(api.db.doc('talkProfiles/'+user),{name});
      w.set(api.db.doc('talkHandles/'+name.toLowerCase()),{uid:user});
      await w.commit();
      if(session!==gen)return;
      registering=false;handle=name;profile();create.close();
      if(talk.open){notice('아이디를 등록했습니다. 댓글을 작성해 보세요.');area.focus();}
    }catch(ex){
      if(session!==gen)return;
      registering=false;validateName();
      if(ex.code==='permission-denied'){
        handleInput.setAttribute('aria-invalid','true');
        $('handleStatus').textContent=nameError(name)||'이미 사용 중이거나 등록할 수 없는 아이디입니다. 다른 아이디를 입력해 주세요.';
        handleInput.focus();
      }else $('handleStatus').textContent=err(ex);
    }
  };
  let lastAdmin=false;
  function account(){
    const next=api.state.user?.uid||'';
    if(lastAdmin!==api.state.admin){
      lastAdmin=api.state.admin;
      if(create.open&&normalizedName()==='관리자')validateName();
    }
    if(uid===next)return;
    const previouslySignedIn=!!uid;
    ++session;++run;
    for(const entry of counts.values())entry.stop?.();
    for(const w of watchers.values())w.stop();
    watchers.clear();dense.clear();
    counts.clear();
    for(const b of cards.querySelectorAll('.comment-jump:not([hidden])'))showCount(b.closest('.card'),0);
    scheduleCounts();
    unwatch?.();unwatch=null;creditKeys=null;commentCredits=null;inventory=null;buying=false;if(shop.open)shop.close();
    stopProfile?.();stopProfile=null;uid=next;handle='';ready=false;profileFailed=false;busy=false;registering=false;
    $('memeGrid').replaceChildren();$('shopStatus').textContent='';$('talkName').textContent='아이디 만들기';$('stickers').replaceChildren();
    if(create.open)create.close();
    $('handleForm').reset();$('handleStatus').textContent='';
    if(previouslySignedIn && talk.open)talk.close();
    reset();profile();wallet();
    if(uid&&api.db){
      const generation=session;
      unwatch=api.db.collection('talkInventory/'+uid+'/stickers').onSnapshot({includeMetadataChanges:true},s=>{
        if(session!==generation||s.metadata.fromCache||s.metadata.hasPendingWrites)return;
        inventory=new Map(s.docs.map(d=>[d.id,d.data().credit]));wallet();
      },()=>{if(session===generation){inventory=null;wallet();}});
      stopProfile=api.db.doc('talkProfiles/'+uid).onSnapshot({includeMetadataChanges:true},s=>{
        if(generation!==session||s.metadata.hasPendingWrites||s.metadata.fromCache)return;
        handle=s.exists?s.data().name:'';ready=true;profile();
        if(handle&&create.open)create.close();
        if(talk.open&&question&&document.activeElement===area&&!handle)askName();
      },()=>{if(generation===session){
        ready=false;handle='';profileFailed=true;profile();
        notice('Google 계정 로그인을 확인해 주세요.');$('communityProfile').textContent='아이디를 확인하지 못했습니다.';
      }});
    }
    if(talk.open)load();
  }
  window.addEventListener('sch:content-state',account);
  $('talkSignIn').onclick=async()=>{try{await api.login();}catch(e){notice(api.errorMessage(e));}};
  $('talkName').onclick=askName;
  function fitComposer(){
    if(!wide)return;
    const v=window.visualViewport;
    talk.style.setProperty('--writing-height',(v?.height||innerHeight)+'px');
    talk.style.setProperty('--writing-top',(v?.offsetTop||0)+'px');
  }
  window.visualViewport?.addEventListener('resize',fitComposer);
  window.visualViewport?.addEventListener('scroll',fitComposer);
  function writing(on,focus=true){
    wide=on;talk.classList.toggle('writing',on);
    $('wideComposer').setAttribute('aria-expanded',String(on));
    fitComposer();
    if(!talk.open)return;
    header();
    if(!focus)return;
    if(on){talk.scrollTop=0;area.focus({preventScroll:true});}
    else {$('wideComposer').focus({preventScroll:true});$('composer').scrollIntoView({block:'nearest'});}
  }
  // The existing sticker field still authorizes exactly one owned emote.
  // An invisible separator in plain text records its position for newer clients.
  const marker='\u2063';
  function draft(){
    let body='',selected='';
    function read(parent){
      for(const node of parent.childNodes){
        if(node.nodeType===Node.TEXT_NODE)body+=node.data.replaceAll(marker,'');
        else if(node.dataset?.emote){
          if(!selected){selected=node.dataset.emote;body+=marker;}
        }else if(node.nodeName==='BR'){
          if(node.nextSibling)body+='\n';
        }else{
          if(node.previousSibling&&/^(DIV|P)$/.test(node.nodeName))body+='\n';
          read(node);
        }
      }
    }
    read(area);
    return {body,selected};
  }
  function countBody(){
    const {body,selected}=draft();
    $('removeEmote').hidden=!selected;
    $('talkLength').textContent=body.length.toLocaleString('en-US')+' / 2,000';
    area.setAttribute('aria-invalid',String(body.length>2000));
    area.classList.toggle('empty',!body);
  }
  function rememberCaret(){
    const s=window.getSelection();
    if(s?.rangeCount&&area.contains(s.anchorNode)&&area.contains(s.focusNode))caret=s.getRangeAt(0).cloneRange();
  }
  if(area.contentEditable!=='plaintext-only'){
    // Keep pasted markup out of older browsers that only support rich editing.
    area.contentEditable='true';
    area.addEventListener('paste',e=>{
      e.preventDefault();
      if(ensure())document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));
    });
  }
  document.addEventListener('selectionchange',rememberCaret);
  $('toggleEmotes').addEventListener('pointerdown',rememberCaret);
  area.addEventListener('drop',e=>e.preventDefault());
  area.addEventListener('input',countBody);
  $('jumpComposer').onclick=$('wideComposer').onclick=()=>{writing(true);ensure();};
  area.addEventListener('pointerdown',e=>{if(!handle){e.preventDefault();askName();}});
  area.addEventListener('beforeinput',e=>{if(!handle){e.preventDefault();askName();}});
  function ensure(){
    if(!logged()||!ready||busy){notice('로그인 상태를 확인하고 있습니다.');return false;}
    if(!handle){askName();return false;}
    return true;
  }
  function sticker(name){
    const img=make('img','talk-emoji');
    img.alt=':'+name+':';img.title=name;img.referrerPolicy='no-referrer';img.loading='lazy';
    img.src='https://cdn.7tv.app/emote/'+emotes[name]+'.webp';
    img.onerror=()=>img.replaceWith(make('span','sticker-alt',img.alt));
    return img;
  }
  const free=Object.keys(emotes).slice(0,10);
  const owned=name=>free.includes(name)||inventory?.has(name);
  const shop=modal('shopTitle','meme-shop','<header><h2 id="shopTitle">이모티콘 상점</h2><button id="shopClose">닫기</button></header><p id="balance"></p><p class="section-help">기본 10개는 무료예요. 나머지는 하나당 1크레딧으로 계속 쓸 수 있습니다. 댓글·답글 등록과 문항별 첫 제보로 1크레딧씩 적립됩니다.</p><p id="shopStatus" role="status"></p><div id="memeGrid"></div><small>밈 이미지 제공 · <a href="https://7tv.app/emotes" rel="noopener noreferrer" target="_blank">7TV</a></small>');
  function wallet(){
    const spent=new Set(inventory?.values());
    const available=inventory&&creditKeys&&commentCredits?[...creditKeys,...commentCredits].filter(k=>!spent.has(k)):null;
    const balance=available?String(available.length):'—';
    $('accountCredit').textContent=balance;
    $('creditShop').hidden=!uid;
    const earnedComments=new Set([...(commentCredits||[]),...[...spent].filter(k=>!k.includes('~'))]);
    $('creditHistory').textContent=available?'제보 '+creditKeys.length+' · 댓글 '+earnedComments.size+' · 사용 '+inventory.size:'크레딧 확인 중';
    $('balance').textContent='잔여 크레딧 '+balance+'   ·   보유 이모티콘 '+(10+(inventory?.size||0))+' / '+Object.keys(emotes).length;
    if(shop.open){
      for(const b of $('memeGrid').children){
        const code=b.dataset.name,have=owned(code);
        b.disabled=!!have || buying || !available;
        b.lastChild.textContent=free.includes(code)?'기본':have?'보유':'1 크레딧';
      }
    }
    if(!$('stickers').hidden)tray(true);
    return available;
  }
  async function buy(name){
    const list=wallet();
    if(!logged()||buying||!list||owned(name))return;
    if(!list.length){$('shopStatus').textContent='잔여 크레딧이 부족합니다.';return;}
    if(!confirm(name+'을(를) 1크레딧에 구매할까요? 구매 후 잔액은 '+(list.length-1)+'크레딧입니다.'))return;
    const gen=session,credit=list[0],ref=api.db.doc('talkInventory/'+uid);
    buying=true;wallet();$('shopStatus').textContent='구매 중…';
    try{
      const w=api.db.batch();
      w.set(ref.collection('spent').doc(credit),{sticker:name});
      w.set(ref.collection('stickers').doc(name),{credit});
      await w.commit();if(session!==gen)return;
      inventory?.set(name,credit);
      $('shopStatus').textContent=name+' 구매 완료 · 댓글의 이모티콘에서 사용할 수 있습니다.';
    }catch(e){if(session===gen)$('shopStatus').textContent='구매하지 못했습니다. 다른 기기에서 사용한 크레딧인지 확인해 주세요.';}
    finally{if(session===gen){buying=false;wallet();}}
  }
  function openShop(){
    if(!logged())return;
    if(!$('memeGrid').children.length){
      for(const name of Object.keys(emotes)){
        const b=button('',()=>buy(name));b.dataset.name=name;b.title=name;
        b.append(sticker(name),make('span','',name),make('b'));$('memeGrid').append(b);
      }
    }
    $('shopStatus').textContent='';shop.showModal();wallet();
  }
  $('openShop').onclick=openShop;$('shopClose').onclick=()=>shop.close();
  function selectSticker(name){
    const range=caret?.cloneRange()||document.createRange();
    if(!area.contains(range.commonAncestorContainer))range.selectNodeContents(area);
    range.collapse(false);
    const previous=area.querySelector('[data-emote]');
    if(previous){
      if(!name||previous.contains(range.startContainer))range.setStartBefore(previous);
      previous.remove();
    }
    let token;
    if(name){
      token=make('span','inline-emote');
      token.contentEditable='false';token.dataset.emote=name;
      const picture=sticker(name);picture.draggable=false;picture.loading='eager';
      token.append(picture);
      range.insertNode(token);
      range.setStartAfter(token);
    }
    range.collapse(true);
    caret=range.cloneRange();
    countBody();area.focus({preventScroll:true});
    const s=window.getSelection();s.removeAllRanges();s.addRange(range);
    (token||area).scrollIntoView({block:'nearest'});
  }
  $('removeEmote').onclick=()=>selectSticker('');
  function messageText(r,cls){
    const text=make('span',cls);
    const body=r.body||'',pos=body.indexOf(marker);
    const append=s=>text.append(s.replaceAll(marker,''));
    const inline=r.sticker&&Object.hasOwn(emotes,r.sticker);
    append(inline&&pos>=0?body.slice(0,pos):body);
    if(inline){
      text.append(sticker(r.sticker));
      if(pos>=0)append(body.slice(pos+1));
    }
    return text;
  }
  function tray(show){
    $('stickers').hidden=!show;$('toggleEmotes').setAttribute('aria-expanded',String(show));
    if(!show)return;
    $('stickers').replaceChildren();
    for(const name of Object.keys(emotes).filter(owned)){
      const b=button('',()=>{tray(false);selectSticker(name);});
      b.title=name;b.setAttribute('aria-label',name);b.append(sticker(name));$('stickers').append(b);
    }
    $('stickers').append(button('상점',openShop));$('stickers').scrollIntoView({block:'nearest'});
  }
  $('toggleEmotes').onclick=()=>{if(ensure())tray($('stickers').hidden);};
  function attach(data){
    imageData=data;$('talkPreview').hidden=!data;
    const img=$('talkPreview').querySelector('img');
    if(data)img.src=data;else img.removeAttribute('src');
    if(data)$('composer').scrollIntoView({block:'nearest'});
  }
  $('talkPicture').onclick=()=>{if(ensure())media.choose(question,attach,notice);};
  $('talkUpload').onclick=()=>{if(ensure())$('talkFile').click();};
  $('talkFile').onchange=e=>{if(ensure())media.file(e.target.files[0],attach,notice);e.target.value='';};
  $('talkDetach').onclick=()=>attach('');
  $('talkRedraw').onclick=()=>media.edit({src:imageData},attach,notice);
  $('talkAnonymous').onchange=()=>{
    $('talkPrivacy').textContent=$('talkAnonymous').checked?'다른 이용자에게는 익명으로 표시됩니다. 운영자는 작성 계정을 확인할 수 있습니다. 사진 속 개인정보에 주의하세요.':'로그인한 이용자에게 아이디와 함께 보입니다. 환자 정보와 개인정보를 올리지 마세요.';
  };
  function responding(row){
    reply=row?.id||'';$('replyBar').hidden=!reply;
    $('replyTarget').textContent=row?(row.author||'익명')+'님에게 답글':'';
    $('talkSend').textContent=reply?'답글 등록':'등록';
    area.dataset.placeholder=reply?'답글을 입력하세요.':'이 문제에 대해 질문하거나 풀이를 남겨 보세요.';
    if(row)writing(true);
    else if(wide)header();
  }
  $('replyCancel').onclick=()=>responding();
  function clearDraft(){
    if(wide)writing(false,false);
    area.replaceChildren();caret=null;countBody();responding();attach('');tray(false);
    $('talkAnonymous').checked=false;$('talkAnonymous').onchange();
  }
  function reset(){
    media.reset();pictures.clear();$('composer').inert=false;clearDraft();notice('');
    rows=[];mine.clear();votes.clear();cursor=null;
    $('talkRows').replaceChildren();$('talkLoading').textContent='';$('moreTalk').hidden=true;
  }
  function hasDraft(){return !!(draft().body.trim()||imageData);}
  function leave(){return !busy && (!hasDraft()||confirm('작성 중인 댓글과 첨부 사진을 지울까요?'));}
  function open(q=null,focus=null){
    if(talk.open&&!leave())return;
    reset();question=q;order='desc';
    if(q&&focus){targetThread=key(q);targetId=focus;}
    if(!talk.open)talk.showModal();
    talk.scrollTop=0;load();
  }
  $('communityOpen').onclick=()=>open();
  $('talkBack').onclick=()=>{if(wide)writing(false);else open();};
  $('talkClose').onclick=()=>{if(leave())talk.close();};
  talk.oncancel=e=>{if(wide){e.preventDefault();writing(false);}else if(!leave())e.preventDefault();};
  talk.onclose=()=>{++run;question=null;reset();};

  $('talkRefresh').onclick=$('feedRefresh').onclick=()=>load();
  $('newest').onclick=()=>{order='desc';load();};
  $('oldest').onclick=()=>{order='asc';load();};
  $('moreTalk').onclick=()=>load(true);
  subject.onchange=()=>{try{sessionStorage.setItem(boardKey,subject.value);}catch{}load();};
  function header(){
    const q=question;
    $('discussionHeading').textContent=wide?(reply?'답글 쓰기':'댓글 쓰기'):q?'문제 댓글':'과목별 게시판';
    $('talkLogin').hidden=!!uid;$('talkMain').hidden=!uid;
    $('talkBack').hidden=!q||!uid;
    $('talkBack').textContent=wide?'← 댓글':'게시판';
    $('feedTools').hidden=!!q;
    for(const id of ['threadHead','composer','talkSort'])$(id).hidden=!q;
    if(q){
      $('threadLabel').textContent=label(q);
      $('threadStem').textContent=q.stem||q.source;

      $('talkPicture').hidden=!media.images(q).length;
      $('newest').setAttribute('aria-pressed',String(order==='desc'));
      $('oldest').setAttribute('aria-pressed',String(order==='asc'));
    }
  }

  async function load(more=false){
    const n=++run, q=question;
    header();notice('');
    if(!logged()||!api.db)return;
    if(!more){
      rows=[];mine.clear();votes.clear();cursor=null;$('talkRows').replaceChildren();
      $('talkTotal').textContent=q?'전체 댓글':'최근 댓글';
    }
    $('moreTalk').hidden=true;
    $('talkLoading').textContent='댓글을 불러오는 중…';
    try{
      const selected=q?'':subject.value;
      let query=posts();
      if(q)query=query.where('thread','==',key(q));
      else if(selected)query=query.where('group','==',groups.boardId(selected));
      query=query.orderBy('at',order).limit(40);
      // A shared historic index contains posts for both campuses. Advance by
      // the last document read, even if a whole page belongs to the other campus.
      const page=async()=>{
        let after=more?cursor:null;
        const campus=selected&&groups.boardId(selected)==='pathology';
        const docs=[];
        while(current(n)){
          const snapshot=await (after?query.startAfter(after):query).get(server);
          after=snapshot.docs.at(-1);
          for(const d of snapshot.docs){
            if(!campus||groups.viewId(d.data().thread.split('~')[0])===selected)docs.push(d);
          }
          if(snapshot.size<40||!campus||docs.length) return {docs,after,more:snapshot.size===40};
        }
      };
      const server={source:'server'};
      const focus=q&&!more&&key(q)===targetThread&&targetId;
      const [docs,own,rating]=await Promise.all([
        page(),
        q?api.db.collection('talkOwners').where('uid','==',uid).where('thread','==',key(q)).get(server):null,
        q?api.db.collection('talkVotes/'+uid+'/items').where('thread','==',key(q)).get(server):null
      ]);
      if(!current(n))return;
      if(own)mine=new Set(own.docs.map(d=>d.id));
      if(rating)votes=new Map(rating.docs.map(d=>[d.id,d.data().value]));
      const combined=new Map(rows.map(r=>[r.id,r]));
      for(const d of docs.docs)combined.set(d.id,{...d.data(),id:d.id});
      if(focus&&!combined.has(focus)){
        const selected=await posts().doc(focus).get(server).catch(()=>null);
        if(!current(n))return;
        if(selected?.exists&&selected.data().thread===key(q))combined.set(focus,{...selected.data(),id:focus});
      }
      rows=[...combined.values()];
      cursor=docs.after;$('moreTalk').hidden=!docs.more;
      paint();
      if(focus){
        const hit=$('talk-'+focus);
        if(hit){hit.classList.add('board-hit');hit.scrollIntoView({block:'center'});}
        targetId='';
      }
    }catch(e){
      if(current(n))$('talkLoading').textContent=err(e);
    }
  }
  function when(row){
    const t=row.at?.toDate?.();if(!t)return '';
    const pad=x=>String(x).padStart(2,'0');
    return pad(t.getMonth()+1)+'.'+pad(t.getDate())+' '+pad(t.getHours())+':'+pad(t.getMinutes());
  }
  function byline(r){
    const top=make('div','post-meta');
    top.append(make('strong',r.author?'':'anonymous',r.author||'익명'));
    if(mine.has(r.id))top.append(make('span','my-post','내 글'));
    top.append(make('time','',when(r)));
    return top;
  }
  function feedPost(r,q){
    const b=make('a','feed-post');
    b.href='index.html?'+new URLSearchParams({subject:q.sid,question:q.no,comment:r.id});
    const tag=make('div','feed-tag');
    tag.append(make('strong','',label(q)),make('span','',r.reply?'답글':'댓글'),make('time','',when(r)),make('span','board-go','문제 보기 →'));
    const text=make('div','feed-preview');
    if(r.body||r.sticker)text.append(messageText(r,'feed-text'));
    if(r.photo)text.append(make('span','photo-chip','사진'));
    b.append(tag,text,make('div','feed-author',(r.author||'익명')+'  ·  추천 '+r.up+'   비추천 '+r.down));
    return b;
  }
  const pictures=new Map();
  function photoButton(r){
    const b=button('사진 보기',async()=>{
      if(pictures.has(r.id)){media.show(pictures.get(r.id));return;}
      b.disabled=true;b.textContent='불러오는 중…';
      try {
        const snap=await api.db.doc('talkImages/'+r.id).get({source:'server'});
        if(!b.isConnected||!logged()||!talk.open)return;
        const src='data:image/jpeg;base64,'+snap.data().jpeg.toBase64();
        const img=make('img');img.alt='첨부 사진 확대';img.src=src;
        await img.decode();
        if(!b.isConnected||!logged()||!talk.open)return;
        pictures.set(r.id,src);b.replaceChildren(img);
      }catch{b.textContent='사진 다시 불러오기';}finally{b.disabled=false;}
    },'comment-photo');
    if(pictures.has(r.id)){
      const img=make('img');img.alt='첨부 사진 확대';img.src=pictures.get(r.id);b.replaceChildren(img);
    }
    return b;
  }
  function comment(r,missing=false){
    const article=make('article','talk-row'+(r.reply?' reply':''));
    article.id='talk-'+r.id;
    if(missing)article.append(make('small','reply-missing','다른 페이지에 있거나 삭제된 댓글의 답글'));
    const top=byline(r);article.append(top);
    if(mine.has(r.id)||api.state.admin)top.append(button('삭제',()=>remove(r),'talk-delete'));
    if(r.body||r.sticker)article.append(messageText(r,'comment-text'));
    if(r.photo)article.append(photoButton(r));
    const actions=make('div','comment-actions');
    if(!r.reply)actions.append(button('답글',()=>{if(ensure())responding(r);},'answer-post'));
    const pair=make('div','vote-pair');
    for(const side of [1,-1]){
      const name=side>0?'추천':'비추천';
      const b=button((side>0?'▲ ':'▼ ')+name+' '+(side>0?r.up:r.down),()=>rate(r,side,pair),side>0?'upvote':'downvote');
      b.setAttribute('aria-pressed',String(votes.get(r.id)===side));
      b.disabled=mine.has(r.id);
      if(b.disabled)b.title='내 댓글에는 투표할 수 없습니다.';
      pair.append(b);
    }
    actions.append(pair);article.append(actions);
    return article;
  }
  function paint(){
    const active=rows.filter(r=>!r.deleted&&api.questions.has(r.thread));
    const box=$('talkRows');box.replaceChildren();
    const total=question?counts.get(key(question))?.n:null;
    $('talkTotal').textContent=(question?'댓글 ':'최근 댓글 ')+(total??(active.length+($('moreTalk').hidden?'':'+')));
    $('talkLoading').textContent=active.length?'':!$('moreTalk').hidden?'더 보기를 눌러 다른 댓글을 확인하세요.':question?'아직 댓글이 없습니다. 첫 질문을 남겨 보세요.':'아직 댓글이 없습니다. 문제에서 댓글을 눌러 대화를 시작하세요.';
    if(!question){
      for(const r of active)box.append(feedPost(r,api.questions.get(r.thread)));
      return;
    }
    const parents=new Set(active.filter(r=>!r.reply).map(r=>r.id));
    const replies=new Map();
    for(const r of active)if(r.reply&&parents.has(r.reply)){
      if(!replies.has(r.reply))replies.set(r.reply,[]);
      replies.get(r.reply).push(r);
    }
    for(const r of active){
      if(r.reply&&parents.has(r.reply))continue;
      box.append(comment(r,!!r.reply));
      for(const child of (replies.get(r.id)||[]).sort((a,b)=>a.at.toMillis()-b.at.toMillis()))box.append(comment(child));
    }
  }
  async function rate(r,side,pair){
    if(!logged()||!navigator.onLine){notice('온라인에서 투표해 주세요.');return;}
    const n=run, user=uid, ref=posts().doc(r.id), own=api.db.doc('talkVotes/'+user+'/items/'+r.id);
    for(const b of pair.children)b.disabled=true;
    try{
      const result=await api.db.runTransaction(async tx=>{
        const doc=await tx.get(ref), prev=await tx.get(own);
        const before=prev.data()?.value||0, value=before===side?0:side;
        const delta=sign=>Number(value===sign)-Number(before===sign);
        const counts={up:doc.data().up+delta(1),down:doc.data().down+delta(-1)};
        if(!current(n)||uid!==user||doc.data().deleted)throw Error();
        tx.update(ref,counts);tx.set(own,{value,thread:r.thread});
        return {value,counts};
      });
      if(current(n)){
        Object.assign(r,result.counts);votes.set(r.id,result.value);
        const old=$('talk-'+r.id);
        if(old)old.replaceWith(comment(r));
        notice('');
      }
    }catch(e){if(current(n))notice(err(e));}
    finally{for(const b of pair.children)b.disabled=false;}
  }
  async function remove(r){
    if(!logged()||!navigator.onLine||!confirm('댓글과 첨부 사진을 삭제할까요? 달린 답글은 유지됩니다.'))return;
    const n=run;
    try{
      const w=api.db.batch();
      w.update(posts().doc(r.id),{deleted:true,author:'',body:'',sticker:'',photo:false});
      if(r.photo)w.delete(api.db.doc('talkImages/'+r.id));
      await w.commit();if(!current(n))return;
      pictures.delete(r.id);r.deleted=true;
      if(reply===r.id)responding();
      paint();notice('삭제했습니다.');
    }catch(e){if(current(n))notice(err(e));}
  }
  $('composer').onsubmit=async e=>{
    e.preventDefault();
    if(!ensure())return;
    const {body:raw,selected}=draft(),body=raw.trim();
    if(raw.length>2000){notice('댓글은 이모티콘을 포함해 2,000자 이내로 작성해 주세요.');area.focus();return;}
    if(!body&&!imageData&&!selected){notice('댓글을 쓰거나 이모티콘 또는 사진을 첨부해 주세요.');return;}
    if(handle==='관리자'&&!api.state.admin&&!$('talkAnonymous').checked){notice('관리자 권한을 확인할 수 없습니다. 계정을 확인하거나 익명으로 작성해 주세요.');return;}
    if(!navigator.onLine){notice('온라인에서 등록할 수 있습니다.');return;}
    const user=uid, q=question, gen=session, thread=key(q), ref=posts().doc();
    const data={thread,group:groups.boardId(q.sid),author:$('talkAnonymous').checked?'':handle,
      at:stamp(),body,reply,photo:!!imageData,sticker:selected,up:0,down:0,deleted:false};
    const batch=api.db.batch();
    batch.set(ref,data);
    batch.set(api.db.doc('talkOwners/'+ref.id),{uid:user,thread});
    batch.set(api.db.doc('talkLimits/'+user),{at:stamp(),id:ref.id});
    if(imageData)batch.set(api.db.doc('talkImages/'+ref.id),{jpeg:firebase.firestore.Blob.fromBase64String(imageData.split(',')[1])});
    busy=true;profile();$('composer').inert=true;notice('등록 중…');
    try{
      await batch.commit();if(session!==gen)return;
      if(imageData)pictures.set(ref.id,imageData);
      clearDraft();order='desc';await load();
      if(session!==gen)return;
      notice('댓글이 등록되었습니다.');
      $('talk-'+ref.id)?.scrollIntoView({block:'center'});
    }catch(ex){
      if(session===gen)notice(ex.code==='permission-denied'?'연속 등록은 3초 후에 가능합니다. 답글을 달 원문이 남아 있는지도 확인해 주세요.':err(ex));
    }finally{if(session===gen){busy=false;$('composer').inert=false;profile();}}
  };
  window.SCHDiscussion={open,messageText,when,askName,
    reportProfile(user){
      return user===uid&&logged()?{ready,name:ready?handle:'',failed:profileFailed}:null;
    },
    credits(user,keys){if(uid===user){creditKeys=keys;wallet();}},
    commentCredits(user,keys){if(uid===user){commentCredits=keys;wallet();}}
  };
  account();
})();
