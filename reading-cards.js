/* Only the single-question navigator uses these steps. The study queue,
   question IDs, grading and progress denominators remain question-based. */
(function(root,create){
  if(typeof module==='object'&&module.exports)module.exports=create;
  else root.SCHReadingCards=create(root.SCHReadingData||[],root.DAPCHIGI?.subjects);
})(globalThis,function create(data,subjects){
  'use strict';
  const key=(sid,no)=>sid+':'+no;
  const itemKey=q=>key(q.sid,q.no);
  const byId=new Map(),replacements=new Map(),cuts=new Map();
  const papers=new Map();
  for(const s of subjects||[])for(const q of s.items){
    if(q.otherPapers?.length)papers.set(key(s.id,q.no),q.otherPapers.map(p=>p.year).filter(Number.isInteger));
  }
  for(const source of data){
    if(!source?.id||!source.sid||!source.title||byId.has(source.id))continue;
    const other=(source.members||[]).flatMap(n=>papers.get(key(source.sid,n))||[]);
    const item=other.length?{...source,years:[...new Set([...source.years,...other])]}:source;
    byId.set(item.id,item);
    if(item.replaces!=null&&item.replaces!=='')replacements.set(key(item.sid,item.replaces),item);
    for(const part of [item.trim].flat()){
      if(!part?.from||!['originalAnswerText','stem'].includes(part.field))continue;
      const k=key(item.sid,part.no)+':'+part.field;
      if(!cuts.has(k))cuts.set(k,[]);
      cuts.get(k).push(part.from);
    }
  }
  function trim(q,field){
    const original=q[field]||'';
    let end=original.length;
    for(const marker of cuts.get(itemKey(q)+':'+field)||[]){
      const i=original.indexOf(marker);
      if(i>0&&i<end)end=i;
    }
    return end===original.length?original:original.slice(0,end).trimEnd();
  }
  function matchesYear(card,year,mode,allYears){
    if(!year||allYears)return true;
    return (card.years||[]).some(y=>mode==='exact'?Number(y)===Number(year):Number(y)>=Number(year));
  }
  function plan(queue,ordered,options={}){
    const {year,yearMode,allYears,filter='all',query='',state=()=>null,pinned,linked}=options;
    const positions=new Map(queue.map((q,i)=>[itemKey(q),i]));
    const ranks=new Map(ordered.map((q,i)=>[itemKey(q),i]));
    const at=new Map(),replace=new Map(),steps=[],questions=[],concepts=new Map();
    for(const item of byId.values()){
      const direct=pinned===item.id;
      if(!direct){
        if(!['all','unsolved','A'].includes(filter))continue;
        if(!matchesYear(item,year,yearMode,allYears))continue;
        if(filter==='unsolved'&&state(item.id))continue;
      }
      const refs=[item.anchor,item.replaces,...(item.members||[])].map(no=>key(item.sid,no));
      const rank=refs.map(k=>ranks.get(k)).find(i=>i!==undefined);
      if(!direct&&rank===undefined)continue;
      const near=refs.map(k=>positions.get(k)).find(i=>i!==undefined);
      if(!direct&&query&&near===undefined&&![item.title,item.text].join(' ').toLowerCase().includes(query))continue;
      const replacement=positions.get(key(item.sid,item.replaces));
      if(replacement!==undefined&&queue[replacement]!==linked&&!queue[replacement].adminCorrection&&!replace.has(replacement)){
        replace.set(replacement,item);
        continue;
      }
      // When the anchor is outside the year range, retain the original order
      // relative to the nearest remaining question without restoring that anchor.
      let slot=near===undefined?queue.findIndex(q=>ranks.get(itemKey(q))>rank):near;
      if(slot<0)slot=queue.length;
      if(!at.has(slot))at.set(slot,[]);
      at.get(slot).push(item);
    }
    function add(item,pos){
      if(item)concepts.set(item.id,steps.length);
      steps.push({pos,card:item||null});
    }
    for(let i=0;i<=queue.length;i++){
      for(const card of at.get(i)||[])add(card,Math.max(0,Math.min(i,queue.length-1)));
      if(i===queue.length)break;
      questions.push(steps.length);
      add(replace.get(i),i);
    }
    return {steps,questions,concepts};
  }
  return {get:id=>byId.get(id),replacement:q=>replacements.get(itemKey(q)),trim,matchesYear,plan};
});
