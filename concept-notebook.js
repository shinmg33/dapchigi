/* Local reading records use a separate store from graded question attempts. */
(function(root,create){
  if(typeof module==='object'&&module.exports)module.exports=create;
  else root.SCHConcepts=create(root);
})(globalThis,function(root){
  'use strict';
  const ownerKey='dapchigi.sync.owner',key=uid=>'dapchigi.concepts.v1.'+uid;
  const validId=id=>typeof id==='string'&&!!id.trim()&&id.length<=512;
  let owner,records;
  function entry(item){
    if(!validId(item?.id)||typeof item.title!=='string'||!item.title.trim()||
        typeof item.sid!=='string'||!/^[a-zA-Z0-9_-]+$/.test(item.sid))return null;
    const years=Array.isArray(item.years)?item.years.filter(y=>/^\d{4}$/.test(String(y))).map(Number):[];
    return Object.freeze({id:item.id,sid:item.sid,title:item.title,
      text:typeof item.text==='string'?item.text:'',
      years:Object.freeze([...new Set(years)]),anchor:String(item.anchor??'')});
  }
  // Finished cards need only the ID. Save a plain-text snapshot for reviews.
  function load(refresh=false){
    const storage=root.localStorage,next=storage.getItem(ownerKey)||'guest';
    if(!refresh&&owner===next&&records)return records;
    let raw=storage.getItem(key(next));
    if(owner==='guest'&&next!==owner&&raw===null){
      const guest=storage.getItem(key('guest'));
      if(guest){
        storage.setItem(key(next),guest);
        storage.removeItem(key('guest'));
        raw=guest;
      }
    }
    let rows;
    try{rows=JSON.parse(raw);}catch{}
    const map=new Map();
    if(Array.isArray(rows))for(const row of rows){
      if(validId(row))map.set(row,'read');
      else{const saved=entry(row);if(saved)map.set(saved.id,saved);}
    }
    owner=next;records=map;return map;
  }
  function state(id){
    try{const v=load().get(id);return v==='read'?'read':v?'review':null;}
    catch{return null;}
  }
  function get(id){
    try{const v=load().get(id);return v&&v!=='read'?v:null;}
    catch{return null;}
  }
  function reviews(){
    try{return [...load().values()].filter(v=>v!=='read').reverse();}
    catch{return [];}
  }
  function notify(id=null,state=null){
    root.dispatchEvent(new root.CustomEvent('sch:concept-change',{detail:{id,state}}));
  }
  function mark(item,next){
    const id=item?.id;
    if(!validId(id)||!['review','read',null].includes(next))return false;
    const value=next==='review'?entry(item):next;
    if(next==='review'&&!value)return false;
    try{
      // Re-read before writing so another tab's completed cards survive.
      const updated=new Map(load(true));
      updated.delete(id);
      if(value)updated.set(id,value);
      const rows=Array.from(updated,([k,v])=>v==='read'?k:v);
      root.localStorage.setItem(key(owner),JSON.stringify(rows));
      records=updated;
    }catch{return false;}
    notify(id,next);return true;
  }
  function refresh(){
    try{load(true);}catch{records=null;}
    notify();
  }
  try{load();}catch{}
  root.addEventListener('storage',e=>{
    if(!e.key||e.key===ownerKey||e.key===key(owner))refresh();
  });
  root.addEventListener('dapchigi:remote',()=>{
    try{if(owner!==(root.localStorage.getItem(ownerKey)||'guest'))refresh();}catch{}
  });
  root.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
  return {state,get,reviews,mark};
});
