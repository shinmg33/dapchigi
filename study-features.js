/* Optional features share a single load attempt per file. A failed request can
   be retried, including after an interrupted offline installation. */
(() => {
  'use strict';
  const loads=new Map(), params=new URLSearchParams(location.search);
  const button=document.getElementById('communityOpen');
  function script(name){
    if(!loads.has(name))loads.set(name,new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      tag.src=name;tag.async=false;tag.onload=resolve;
      tag.onerror=()=>{loads.delete(name);tag.remove();reject(new Error(name));};
      document.head.append(tag);
    }));
    return loads.get(name);
  }
  function failed(){
    const notice=document.getElementById('questionNotice');
    notice.textContent='기능을 불러오지 못했습니다. 연결 후 다시 눌러 주세요.';notice.hidden=false;
  }
  const community=()=>Promise.all(['talk-media.js','discussion.js','report-ui.js','activity.js'].map(script));
  const tutor=()=>Promise.all(['tutor-api.js','tutor-images.js','tutor.js'].map(script));
  const run=fn=>community().then(fn).catch(failed);
  button.onclick=()=>run(()=>window.SCHDiscussion.open());
  document.getElementById('openAccount').addEventListener('click',()=>run(()=>{}));
  function notifications(){
    if(window.SCHContent.state.user)run(()=>{});
    // Without a controlling worker, keep guest drafts available if the
    // network drops after corrections have connected.
    else if(window.SCHContent.state.connected&&!navigator.serviceWorker?.controller)
      script('report-ui.js').catch(()=>{});
  }
  window.addEventListener('sch:content-state',notifications);
  window.addEventListener('online',notifications);
  window.SCHFeatures={community,tutor,failed,run,params};
  if(params.has('comment')||params.has('report'))run(()=>{});
  notifications();
})();
