// Coalesce keystrokes while a checkpoint is in flight. Every later request includes
// all unacknowledged edits so a pagehide request can safely overtake an earlier one.
export function autosave({job,post,snapshot,indicator}){
  let seq=0,active,failed=false,stopped=false,large=false,sent=0;
  const dirty=new Map();
  function mark(key='position'){
    if(stopped)return;
    dirty.set(key,++seq);
    indicator('saving');
    if(!active)queueMicrotask(start);
  }
  function packet(){
    const body={job,seq,...snapshot(dirty)};
    const size=new TextEncoder().encode(JSON.stringify(body)).length;
    return {body,keep:size<30000};
  }
  async function write(){
    while(dirty.size&&!stopped){
      const {body,keep}=packet();
      large=!keep;
      if(keep)sent=body.seq;
      const result=await post('exam-update',body,keep);
      if(stopped)return;
      for(const [k,v] of dirty)if(v<=result.seq)dirty.delete(k);
      failed=false;large=false;
      if(!dirty.size)indicator('ok',result.updated);
    }
  }
  function start(){
    if(stopped||active||!dirty.size)return;
    active=write().catch(e=>{
      if(!stopped){failed=true;sent=0;indicator('error',e.message);}
    }).finally(()=>{
      active=null;
      if(!failed&&dirty.size)start();
    });
  }
  async function flush(){
    if(stopped)return;
    start();
    while(active){
      await active;
      if(failed)throw Error('검토 내용이 저장되지 않았습니다. 이 창을 유지하고 다시 저장해 주세요.');
    }
  }
  function leaving(){
    if(stopped||!dirty.size||sent===seq)return;
    const {body,keep}=packet();
    if(keep){
      sent=seq;
      post('exam-update',body,true).catch(()=>{if(sent===body.seq)sent=0;});
    }
    else start();
  }
  return {mark,flush,leaving,warn:()=>failed||large,stop(){stopped=true;dirty.clear();}};
}
