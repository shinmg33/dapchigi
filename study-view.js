/* DOM ownership, scroll anchors and interruptible list rendering. */
(() => {
  'use strict';
  const get=id=>document.getElementById(id);
  const key=SCHStudySession.key;
  // Older revisions deferred the entire source. Only these checked regions of
  // those originals are safe before self-review. Match the file and original
  // top edge, so a changed crop or a new import cannot expose a solution.
  const questionImages=new Set([
    'an/pdf-0016-q-7','eye/pdf-0040-q-24','eye/pdf-0041-q-24','eye/pdf-0043-q-24',
    'eye/pdf-0053-q-27','eye/pdf-0054-q-27','eye/pdf-0137-q-70','eye/pdf-0180-q-85',
    'eye/pdf-0279-q-121','eye/pdf-0280-q-121','eye/pdf-0293-q-124','eye/pdf-0417-q-170',
    'lm3/pdf-0039-q-31','lm4/pdf-0069-q-40','lm4/pdf-0069-q-41','os/pdf-0225-q-130'
  ].map(name=>'assets/img/imported/'+name+'.jpg'));
  // Original image height, bottom of question, PDF page (width 889 px).
  const imageLimits={
    'assets/img/imported/eye/pdf-0138-q-71.jpg':[379,274,71],
    'assets/img/imported/path_cheonan1/pdf-0003-q-2.jpg':[155,78,2],
    'assets/img/imported/path_cheonan1/pdf-0006-q-5.jpg':[253,115,5],
    'assets/img/imported/path_cheonan1/pdf-0016-q-14.jpg':[109,53,14]
  };
  // Per PDF page, map top of the stored crop to bottom of the question.
  // For mixed content, list only the spans excluding annotations or keys.
  const pageLimits={
    'pedi/p0466':{488.54:643.1},'em/p0004':{716.54:744.86},'em/p0090':{649.82:758.3},
    'og/p0033':{313.02:351},'og/p0089':{649.67:704},'og/p0119':{34.57:145.83},'og/p0248':{312.3:384},
    'ob/p0045':{314.94:698.63},'ob/p0096':{117.75:156},'ob/p0226':{696.95:841.92},'ob/p0227':{0:63.49},
    'su/p0291':{734.99:841.92},'su/p0292':{0:292},'su/p0450':{731.15:760},
    'pm/p0027':{629.09:789.75},'pm/p0182':{231.24:444.45},'pm/p0221':{632.1:748.47},
    'pm-16/p0012':{184.03:352.51},'pm-15/p0065':{421.39:621.79},'pm-05/p0008':{375.18:500.24},
    'pm-06/p0003':{469.52:674.51},'pm-06/p0016':{419.58:468},'pm-12/p0018':{516:538},
    'pm-12/p0022':{430:478},'pm-14/p0004':{295.87:335},'pm-14/p0008':{463.87:595.15},
    'path/p0007':{354.58:510.96},'path/p0040':{34.85:144.31},
    'derm/p0007':{481.11:513},'derm/p0008':{554.6:590},'derm/p0038':{261:288},
    'derm/p0092':{368.41:691},'derm/p0131':{342.85:373},
    'uro/p0093':{603.98:715.1},'uro/p0107':{741.26:755.18},'uro/p0144':{131:169},'uro/p0156':{212:365},
    'ns/p0037':{47.81:146.65},'ns/p0066':{52:104,194.67:288.67},'ns/p0084':{680.37:804.56},
    'ns/p0093':{80.66:181},'ns/p0095':{132.86:260.79},'ns/p0112':{464:[[493,822]]},
    'ns/p0117':{31.33:276},'ns/p0151':{530.63:654.81},'ns/p0167':{34.01:[[34.01,76],[155,258.54]]},
    'ns/p0168':{612.7:[[650,783.53]]},'ns/p0169':{330:385.33,386:538.67},
    'ns/p0173':{596.67:633.33},'ns/p0174':{30.67:244},'ns/p0209':{82.15:223.9},
    'ns/p0214':{770.96:842},'ns/p0215':{0:94},'ns/p0216':{233.95:291.39},
    'rm/p0020':{159.15:269.82},'rm/p0043':{560.72:841.92},'rm/p0044':{0:80.91},
    'cs/p0008':{487.56:577},'cs/p0068':{150.37:412},'cs/p0072':{126:410},'cs/p0079':{372.74:696},
    'eye/p0156':{207:320},'lm3/p0016':{136:262}
  };
  function questionPreview(item){
    const sourceImages=[],sourcePages=[];
    for(const src of item.sourceImages||[]){
      if(questionImages.has(src))sourceImages.push(src);
      else if(imageLimits[src]){
        const [height,bottom,page]=imageLimits[src];
        sourcePages.push({src,page,size:[889,height],rect:[0,0,889,bottom]});
      }
    }
    for(const page of item.sourcePages||[]){
      const [left,top,right,bottom]=page.rect;
      const file=/^assets\/sources\/([\w-]+\/p\d+)\.webp$/.exec(page.src)?.[1];
      const limit=pageLimits[file]?.[top];
      if(!limit)continue;
      for(const [y0,y1] of Array.isArray(limit)?limit:[[top,limit]]){
        if(y0<bottom)sourcePages.push({...page,rect:[left,y0,right,Math.min(y1,bottom)]});
      }
    }
    if(sourceImages.length||sourcePages.length)return {sourceImages,sourcePages};
    // Some originals contain only a solution. Require an explicit reveal,
    // even when the learner left the source open on a previous attempt.
    return {includesSolution:true,sourceImages:item.sourceImages,sourcePages:item.sourcePages,
      originalQuestionText:item.originalQuestionText};
  }
  function create(){
    const root=get('list'), mounted=new Map();
    let job=0,positionFrame=0;
    const positions=new Map();
    function position(current,total){
      const bar=get('scopeProgress');
      const text=total ? total+'문제 중 '+current+'번째' : '현재 범위에 문항 없음';
      if(bar.title===text)return;
      bar.max=total||1;
      bar.value=current;
      bar.title=text;
      bar.setAttribute('aria-valuetext',text);
    }
    function trackPosition(){
      if(!positions.size||positionFrame)return;
      positionFrame=requestAnimationFrame(()=>{
        positionFrame=0;
        if(!positions.size)return;
        const last=scrollY>0 && scrollY+innerHeight>=document.documentElement.scrollHeight-1;
        // The previous card's footer can still sit under the sticky bar.
        // Use the reading area, independently of the restoration anchor.
        const card=atReadingLine(innerHeight/3)?.closest('.card');
        const current=last ? positions.size : scrollY===0 ? 1 : card&&positions.get(key(card.dataset));
        if(current)position(current,positions.size);
      });
    }
    window.addEventListener('scroll',trackPosition,{passive:true});
    window.addEventListener('resize',trackPosition);
    const cardFor=item=>{
      const id=key(item),node=mounted.get(id);
      return node?.isConnected&&key(node.dataset)===id?node:null;
    };
    function clear(){
      cancelAnimationFrame(job);job=0;mounted.clear();positions.clear();root.replaceChildren();
      root.removeAttribute('aria-busy');
    }
    function atReadingLine(minimum=0){
      const top=Math.max(0,get('topbar').getBoundingClientRect().bottom);
      const x=Math.min(innerWidth-1,Math.max(0,root.getBoundingClientRect().left+root.clientWidth*.4));
      const y=Math.min(innerHeight-1,Math.max(minimum,top+48));
      return document.elementsFromPoint(x,y).find(n=>root.contains(n)&&n.closest('.card'));
    }
    function anchor(){
      const at=atReadingLine();
      const card=at?.closest('.card')||document.activeElement?.closest('#list .card');
      const part=at?.closest('.explain,.actions,.choices,.stem-zone,.memo-box,.meta');
      const node=part||card;
      return {id:card?.dataset.sid?{sid:card.dataset.sid,no:card.dataset.no}:null,
        part:part?.classList[0],offset:node?.getBoundingClientRect().top,scroll:scrollY,
        focused:document.activeElement};
    }
    function restore(a,focus=false){
      if(!a)return;
      const card=a.id&&cardFor(a.id);
      const node=(card&&a.part&&card.querySelector('.'+CSS.escape(a.part)))||card;
      const top=node?scrollY+node.getBoundingClientRect().top-a.offset:a.scroll;
      if(Math.abs(scrollY-top)>.5)window.scrollTo({top,behavior:'instant'});
      if(focus&&a.focused?.isConnected&&!a.focused.closest('[hidden]'))a.focused.focus({preventScroll:true});
    }
    // Stable rows keep keyboard focus and browser state. Build long lists
    // progressively but finish all rows so find-in-page still sees them.
    function list(items,render,{reuse=false,priority}={}){
      cancelAnimationFrame(job);
      if(!reuse)clear();
      positions.clear();
      items.forEach((item,i)=>positions.set(key(item),i+1));
      for(const [id,node] of mounted)if(!positions.has(id)){node.remove();mounted.delete(id);}
      position(items.length?1:0,items.length);
      let index=0,prev=null;
      const first=priority?items.findIndex(q=>key(q)===key(priority)):-1;
      const chunk=()=>{
        const end=items.length<=500||reuse&&mounted.size>=items.length-20?items.length:Math.min(items.length,Math.max(first+3,index+(index?80:36)));
        for(;index<end;index++){
          const q=items[index];
          const before=prev?prev.nextElementSibling:root.firstElementChild;
          const card=cardFor(q)||render(q);
          if(card!==before)root.insertBefore(card,before);
          prev=card;
        }
        if(index<items.length){
          root.setAttribute('aria-busy','true');
          job=requestAnimationFrame(chunk);
        }else{root.removeAttribute('aria-busy');job=0;}
      };
      chunk();
      trackPosition();
    }
    return {cardFor,clear,anchor,restore,list,position,register:(q,c)=>mounted.set(key(q),c)};
  }
  function search(input,apply){
    let composing=false, timer;
    function flush(){
      clearTimeout(timer);
      if(!composing)apply(input.value.trim().toLowerCase());
    }
    function schedule(event){
      clearTimeout(timer);
      if(composing||event?.isComposing)return;
      if(!event?.isTrusted||!input.value)return flush();
      timer=setTimeout(flush,100);
    }
    input.addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);});
    input.addEventListener('compositionend',()=>{composing=false;schedule();});
    input.addEventListener('input',schedule);
    input.addEventListener('keydown',e=>{if(e.key==='Enter')flush();});
    input.addEventListener('change',flush);
    return ()=>{clearTimeout(timer);composing=false;};
  }
  window.SCHStudyView={create,search,questionPreview};
})();
