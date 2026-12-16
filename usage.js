(function(){
  'use strict';
  const H=3600000,day=24*H;
  const korea=ms=>Math.floor((ms+9*H)/day)*day-9*H;
  const pacificDate=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'numeric',day:'numeric'});
  function civil(ms){
    const p=Object.fromEntries(pacificDate.formatToParts(ms).map(x=>[x.type,x.value]));
    return Date.UTC(+p.year,p.month-1,+p.day);
  }
  function reset(ms){
    const d=civil(ms);
    return d+(civil(d+7*H)===d?7:8)*H;
  }
  async function readStats(project,get,now=Date.now()){
    const since=reset(now),asOf=Math.floor(now/60000-4)*60000;
    if(asOf<=since)throw Error('reset');
    const stats={since,asOf};
    await Promise.all(['read','write','delete'].map(async name=>{
      let token,total=0;
      do{
        const params=new URLSearchParams({
          filter:'metric.type="firestore.googleapis.com/document/'+name+'_ops_count" AND resource.type="firestore.googleapis.com/Database"',
          'interval.startTime':new Date(since).toISOString(),'interval.endTime':new Date(asOf).toISOString(),
          pageSize:100000,...(token?{pageToken:token}:{})
        });
        const data=await get('/v3/projects/'+project+'/timeSeries?'+params);
        if(data.executionErrors?.length||data.error)throw Error('metrics');
        for(const s of data.timeSeries||[])for(const p of s.points||[]){
          total+=Number(p.value.int64Value);
        }
        token=data.nextPageToken;
      }while(token);
      if(!Number.isSafeInteger(total)||total<0)throw Error('metrics');
      stats[name+'s']=total;
    }));
    return stats;
  }
  if(typeof module==='object'&&module.exports){module.exports={korea,reset,readStats};return;}
  const byId=id=>document.getElementById(id);
  const panel=byId('adminUsage'),client=window.SCHContent;
  if(!panel){
    let timer,pending;
    function visit(){
      const user=client?.auth?.currentUser;
      if(!user?.emailVerified||!client.db||document.hidden||!navigator.onLine)return;
      const date=korea(Date.now()),key='sch.visit.'+user.uid;
      clearTimeout(timer);timer=setTimeout(visit,date+day-Date.now()+2000);
      try{if(localStorage.getItem(key)===String(date))return;}catch{}
      if(pending===key)return;
      pending=key;
      client.db.doc('dailyUsers/'+user.uid).set({seenAt:firebase.firestore.FieldValue.serverTimestamp()})
        .then(()=>{try{localStorage.setItem(key,String(date));}catch{}})
        .catch(()=>{}).finally(()=>{if(pending===key)pending=null;});
    }
    window.addEventListener('sch:sync-ready',visit);
    window.addEventListener('sch:content-state',visit);
    window.addEventListener('online',visit);
    document.addEventListener('visibilitychange',visit);
    visit();
    return;
  }
  if(!client)return;
  const button=byId('usageRefresh'),time=byId('usageTime'),meters=byId('usageMeters'),status=byId('usageStatus');
  const stamp=ms=>new Date(ms).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  let owner,serial=0,count,stats;
  function render(){
    meters.replaceChildren();
    const good=stats&&stats.since===reset(Date.now());
    time.textContent=good?'집계 구간  '+stamp(stats.since)+' – '+stamp(stats.asOf)+' (한국 시간)':'새 집계 구간의 사용량을 새로고침해 주세요.';
    for(const [label,value,limit] of [['오늘 접속',count],['읽기',good?stats.reads:null,50000],['쓰기',good?stats.writes:null,20000],['삭제',good?stats.deletes:null,20000]]){
      const tile=document.createElement('div'),title=document.createElement('span'),amount=document.createElement('strong');
      title.textContent=label;
      amount.textContent=value==null?'—':value.toLocaleString('ko-KR')+(limit?'건':'명');
      tile.append(title,amount);
      if(limit&&value!=null){
        const bar=document.createElement('progress'),ratio=document.createElement('small');
        bar.max=limit;bar.value=value;bar.setAttribute('aria-label',label+' 사용률');
        ratio.textContent=limit.toLocaleString('ko-KR')+'건 중 '+(100*value/limit).toFixed(1)+'%';
        tile.append(bar,ratio);
      }
      meters.append(tile);
    }
  }
  async function json(url,token,body){
    const res=await fetch(url,{cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    if(!res.ok)throw Error('metrics');
    return res.json();
  }
  async function active(user,project){
    const date=new Date(korea(Date.now()));
    if(project.startsWith('demo-'))return (await client.db.collection('dailyUsers').where('seenAt','>=',date).get({source:'server'})).size;
    const rows=await json('https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents:runAggregationQuery',
      await user.getIdToken(),{structuredAggregationQuery:{structuredQuery:{
        from:[{collectionId:'dailyUsers'}],where:{fieldFilter:{field:{fieldPath:'seenAt'},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:date.toISOString()}}}
      },aggregations:[{count:{},alias:'total'}]}});
    return Number(rows.find(r=>r.result).result.aggregateFields.total.integerValue);
  }
  async function load(refresh){
    const user=client.auth?.currentUser;
    if(!owner||owner!==user?.uid||!client.state.admin)return;
    const seq=++serial,project=client.db.app.options.projectId,ref=client.db.doc('serviceStats/firestore');
    const current=()=>seq===serial&&owner===user.uid&&owner===client.auth.currentUser?.uid&&client.state.admin;
    button.disabled=true;status.textContent='집계 확인 중…';
    async function usage(){
      if(!refresh)return (await ref.get({source:'server'})).data();
      const provider=new firebase.auth.GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/monitoring.read');
      const result=await user.reauthenticateWithPopup(provider);
      if(!current()||!result.credential?.accessToken)throw Error('auth');
      const info=await readStats(project,p=>json('https://monitoring.googleapis.com'+p,result.credential.accessToken));
      if(current())await ref.set(info);
      return info;
    }
    const [metrics,users]=await Promise.allSettled([usage(),active(user,project)]);
    if(!current())return;
    if(metrics.status==='fulfilled')stats=metrics.value;
    count=users.value;
    button.disabled=false;
    const notes=[];
    if(metrics.status==='rejected')notes.push(metrics.reason?.message==='reset'?'초기화 직후입니다. 5분 뒤 다시 확인해 주세요.':'사용량 조회에 실패했습니다. 마지막 집계 시각과 Google 모니터링 권한을 확인해 주세요.');
    if(users.status==='rejected')notes.push('오늘 접속 수를 확인할 수 없습니다.');
    status.textContent=notes.join(' ')||'오늘 접속은 한국 시간 기준입니다. 사용량은 마지막 조회 시점의 추정치입니다.';
    render();
  }
  function auth(){
    const uid=client.state.admin&&client.auth?.currentUser?.uid;
    if(uid===owner)return;
    owner=uid;++serial;panel.hidden=!uid;
    stats=count=null;status.textContent=time.textContent='';meters.replaceChildren();
    if(uid)load(false);
  }
  button.addEventListener('click',()=>load(true));
  window.addEventListener('sch:content-state',auth);
  auth();
})();
