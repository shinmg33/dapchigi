(() => {
 'use strict';
 const index=globalThis.DAPCHIGI_THEORY_INDEX, $=id=>document.getElementById(id);
 const base=new URL(location.protocol==='file:'?'./kmle/':index.base,location.href);
 const books=new Map(index.books.map(b=>[b.id,b])), entries=Object.entries(index.entries);
 $('theoryCounts').textContent = books.size + '과목 · ' + entries.length.toLocaleString('ko-KR') + '개 이론';
 const CACHE='dapchigi-kmle-v1';let current=null,generation=0,controller=null;
 const from=new URL(location.href).searchParams.get('from');
 if(from&&/^[a-z0-9_]+:[a-z0-9-]+$/i.test(from)){
  const [subject,question]=from.split(':');$('backToQuestion').href='index.html?'+new URLSearchParams({subject,question});
  $('backToQuestion').textContent='보던 문제로';
 }else if(from==='concepts'){
  $('backToQuestion').href='index.html#review-concepts';
  $('backToQuestion').textContent='개념노트로';
 }
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const norm=s=>s.toLowerCase().replace(/[\s·,()[\]-]/g,'').replaceAll('갑상선','갑상샘').replaceAll('전립선','전립샘');
 function href(key){const p=new URLSearchParams({id:key});if(from)p.set('from',from);return 'theory.html?'+p;}
 function trail(entry){const b=books.get(entry.book);return b.title+' · '+b.chapters.filter(c=>entry.chapters.includes(c.id)).map(c=>c.title).join(' / ');}
 function paintReview(){
  const button=$('reviewTheory'),marked=window.SCHConcepts?.state('kmle:'+current)==='review';
  button.disabled=!current||!window.SCHConcepts;
  button.setAttribute('aria-pressed',String(marked));
  button.textContent=marked?'개념노트에서 해제':'개념노트에 추가';
  $('reviewTheoryStatus').textContent='';
 }
 $('reviewTheory').onclick=()=>{
  const entry=index.entries[current],store=window.SCHConcepts;
  if(!entry||!store)return;
  const id='kmle:'+current,remove=store.state(id)==='review';
  const ok=store.mark({id,sid:entry.book,title:entry.title,text:trail(entry)},remove?null:'review');
  $('reviewTheoryStatus').textContent=ok?(remove?'개념노트에서 해제했습니다.':'이 기기의 개념노트에 추가했습니다.'):'저장할 수 없습니다. 기기의 저장 공간을 확인해 주세요.';
 };
 window.addEventListener('sch:concept-change',paintReview);
 function link(key,detail=false){const e=index.entries[key];const a=node('a',e.title);a.href=href(key);a.dataset.theory=key;if(current===key)a.setAttribute('aria-current','page');if(detail)a.append(node('small',trail(e)));return a;}
 function showLibrary(open){document.body.classList.toggle('library-open',open);$('libraryToggle').setAttribute('aria-expanded',String(open));$('libraryToggle').textContent=open?'본문 보기':'목차·검색';}
 const totals=new Map();
 for(const [,item] of entries)totals.set(item.book,(totals.get(item.book)||0)+1);
 function setBook(id,focus){
  $('theorySearch').value='';$('theoryBook').value=id;
  renderList();
  $(focus).focus({preventScroll:true});
  $('libraryPanel').scrollTop=0;
  if(!current)window.scrollTo(0,0);
 }
 $('libraryReset').onclick=()=>setBook('','theorySearch');
 $('browseAll').onclick=()=>setBook('','browseTitle');

 // The desktop reading column can open a book without expanding the entire outline.
 function browse(book,query,matched){
  const results=$('browseItems');
  results.replaceChildren();
  $('browseAll').hidden=!book&&!query;
  $('browseTitle').textContent=query?'검색 결과':book?books.get(book).title:'과목별 이론';
  $('browseHint').textContent=book||query
    ?matched.length?matched.length+'개 이론에서 읽을 내용을 선택하세요.':'검색 결과가 없습니다. 과목이나 검색어를 바꿔 보세요.'
    :'과목을 선택해 단원과 이론을 찾아보세요.';
  results.className=book||query?'browse-topics':'browse-books';
  if(!book&&!query){
   for(const b of books.values()){
    const button=node('button');button.type='button';button.dataset.book=b.id;
    button.append(node('strong',b.title),node('span',(totals.get(b.id)||0)+'개'),SCHUI.icon('right'));
    button.onclick=()=>setBook(b.id,'browseTitle');results.append(button);
   }
  }else if(query){
   for(const [key] of matched)results.append(link(key,true));
  }else{
   for(const chapter of books.get(book).chapters){
    results.append(node('h3',chapter.title));
    for(const key of chapter.theories)results.append(link(key));
   }
  }
 }
 function renderList(){
  const query=norm($('theorySearch').value),book=$('theoryBook').value,root=$('theoryList');root.replaceChildren();
  const matched=entries.filter(([key,e])=>(!book||e.book===book)&&(!query||norm(e.title+' '+trail(e)+' '+e.headings.join(' ')).includes(query)));
  $('searchCount').textContent=`${matched.length}개 이론`;
  $('libraryReset').hidden=!query&&!book;
  if(!current)browse(book,query,matched);
  if(query){for(const [key]of matched)root.append(link(key,true));if(!matched.length)root.append(node('p','검색 결과가 없습니다. 다른 질환명이나 단원명으로 검색해 보세요.'));return;}
  for(const b of index.books){if(book&&b.id!==book)continue;const d=node('details'),summary=node('summary',b.title);d.open=!!book||index.entries[current]?.book===b.id;summary.append(node('span',String(totals.get(b.id)||0),'book-total'));d.append(summary);
   for(const c of b.chapters){d.append(node('p',c.title,'chapter-title'));for(const key of c.theories)d.append(link(key));}root.append(d);
  }
 }
 function cacheKey(file){const u=new URL(file,base);u.searchParams.set('asset',index.assets[file]);return u.href;}
 async function cached(file){if(!('caches'in window)||location.protocol==='file:')return null;return (await caches.open(CACHE)).match(cacheKey(file));}
 async function saved(entry){if(!('caches'in window)||location.protocol==='file:')return false;const c=await caches.open(CACHE);for(const file of entry.files)if(!await c.match(cacheKey(file)))return false;return true;}
 async function content(key){
  if(globalThis.DAPCHIGI_THEORY_CONTENT?.[key])return globalThis.DAPCHIGI_THEORY_CONTENT[key];
  const e=index.entries[key],response=await cached(e.file),blob=response?URL.createObjectURL(await response.blob()):null;
  try {await new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src=blob||new URL(e.file,base).href;
   const timer=setTimeout(()=>{script.remove();reject(new Error('이론을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해주세요.'));},20000);
   script.onload=()=>{clearTimeout(timer);script.remove();resolve();};script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error('이론을 불러오지 못했습니다. 연결 후 다시 시도하거나, 미리 저장한 이론을 열어주세요.'));};document.head.append(script);
  });}finally{if(blob)URL.revokeObjectURL(blob);}
  const result=globalThis.DAPCHIGI_THEORY_CONTENT?.[key];if(!result||result.key!==key)throw new Error('이론 자료를 확인할 수 없습니다.');return result;
 }
 async function show(key,push=false){
  const turn=++generation;controller?.abort();controller=null;current=Object.hasOwn(index.entries,key)?key:null;
  paintReview();
  if(push)history.pushState({},'',href(key));
  $('theoryArticle').hidden=!current;$('theoryWelcome').hidden=!!current;renderList();
  if(!current){
   showLibrary(true);document.title='국시 이론 정리 · SCH library';
   if(key){
    $('browseTitle').textContent='해당 이론을 찾을 수 없습니다. 목차에서 선택해주세요.';
    $('searchCount').textContent='이론을 찾지 못했습니다. 목차에서 다시 선택하세요.';
   }
   return;
  }
  const entry=index.entries[key];showLibrary(false);$('theoryBreadcrumb').textContent=trail(entry);$('theoryTitle').textContent=entry.title;document.title=entry.title+' · 국시 이론 · SCH library';
  $('theoryContent').replaceChildren();$('theoryStatus').textContent='이론을 불러오는 중…';$('theorySize').textContent=(entry.bytes/1024/1024).toFixed(1)+'\u00a0MB';$('saveTheory').disabled=false;$('cancelTheory').hidden=true;
  $('saveTheory').textContent='이 이론 오프라인 저장';window.scrollTo(0,0);
  try {
   const data=await content(key);if(turn!==generation)return;
   $('theoryContent').innerHTML=data.html.replaceAll('__KMLE_BASE__',base.href);
   for(const table of $('theoryContent').querySelectorAll('table')){const wrap=node('div',null,'theory-table-wrap');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','이론 표 · 좌우로 스크롤');table.before(wrap);wrap.append(table);}
   for(const img of $('theoryContent').querySelectorAll('img')){
     window.SCHUI?.dimensions(img);img.loading='lazy';
     if(img.closest('a,button'))continue;
     const button=node('button',null,'image-button');button.type='button';button.setAttribute('aria-label',(img.alt||'이론 그림')+' 확대');
     img.before(button);button.append(img);button.addEventListener('click',()=>{
       const enlarged=$('theoryImage').querySelector('img');enlarged.src=img.src;enlarged.alt=img.alt||'확대한 이론 그림';
       $('theoryImage').showModal();
     });
   }
   // Cached media is also usable before the newest worker takes control.
   for(const media of $('theoryContent').querySelectorAll('img,video'))media.addEventListener('error',()=>{media.alt='이 그림은 인터넷 연결 또는 이론 저장 후 볼 수 있습니다.';},{once:true});
   const isSaved=await saved(entry);if(turn!==generation)return;
   $('theoryStatus').textContent=isSaved?'오프라인 저장 완료 · 인터넷 없이 볼 수 있습니다.':'';
   $('saveTheory').textContent=isSaved?'저장 상태 확인':'이 이론 오프라인 저장';
  }catch(error){if(turn!==generation)return;$('theoryStatus').textContent=error.message;const retry=node('button','다시 불러오기');retry.onclick=()=>show(key);$('theoryContent').append(retry);}
 }
 async function download(){
  if(!current)return;
  if(location.protocol==='file:'){$('theoryStatus').textContent='다운로드한 이론 파일은 이미 이 기기에 저장되어 있습니다.';return;}
  if(!('caches'in window)){$('theoryStatus').textContent='이 브라우저에서는 오프라인 저장을 지원하지 않습니다.';return;}
  const key=current,e=index.entries[key],turn=generation,ac=new AbortController();controller=ac;
  $('saveTheory').disabled=true;$('cancelTheory').hidden=false;let done=0;
  try {
   const cache=await caches.open(CACHE);let next=0;
   await Promise.all(Array.from({length:4},async()=>{
    while(next<e.files.length){if(ac.signal.aborted)throw new DOMException('중단','AbortError');const file=e.files[next++];const url=cacheKey(file);
     if(!await cache.match(url)){const res=await fetch(new URL(file,base),{signal:ac.signal,cache:'reload'});if(!res.ok||res.headers.has('X-Dapchigi-Offline-Missing'))throw new Error('자료 일부를 받지 못했습니다. 연결을 확인하고 다시 저장해주세요.');await cache.put(url,res);}
     done++;if(turn===generation)$('theoryStatus').textContent=`오프라인 저장 중 ${done} / ${e.files.length}`;
    }
   }));
   if(turn===generation){$('theoryStatus').textContent='오프라인 저장 완료 · 인터넷 없이 볼 수 있습니다.';$('saveTheory').textContent='저장 상태 확인';}
  }catch(error){ac.abort();if(turn===generation)$('theoryStatus').textContent=error.name==='AbortError'?'저장을 중단했습니다. 다시 누르면 이어서 저장합니다.':error.message;}
  finally{if(turn===generation){$('saveTheory').disabled=false;$('cancelTheory').hidden=true;}if(controller===ac)controller=null;}
 }
 for(const b of index.books){const option=node('option',b.title);option.value=b.id;$('theoryBook').append(option);}
 $('theorySearch').addEventListener('input',renderList);$('theoryBook').addEventListener('change',renderList);
 $('libraryToggle').onclick=()=>showLibrary(!document.body.classList.contains('library-open'));
 $('saveTheory').onclick=download;$('cancelTheory').onclick=()=>controller?.abort();$('theoryTop').onclick=()=>window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 document.addEventListener('click',event=>{const a=event.target.closest('a[data-theory],a.theory-internal');if(!a||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const key=a.dataset.theory||new URL(a.href,location.href).searchParams.get('id');if(!index.entries[key])return;event.preventDefault();show(key,true);
 });
 $('theoryContent').addEventListener('click',event=>{const img=event.target.closest('img');if(!img||img.closest('button.image-button'))return;$('theoryImage').querySelector('img').src=img.src;$('theoryImage').showModal();});
 $('closeTheoryImage').onclick=()=>$('theoryImage').close();window.addEventListener('popstate',()=>show(new URL(location.href).searchParams.get('id')));
 if(location.protocol!=='file:'&&'serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
 show(new URL(location.href).searchParams.get('id'));
})();
