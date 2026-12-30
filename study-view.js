/* DOM ownership, scroll anchors and interruptible list rendering. */
(() => {
  'use strict';
  const get=id=>document.getElementById(id);
  const key=SCHStudySession.key;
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
  window.SCHStudyView={create,search};
})();
