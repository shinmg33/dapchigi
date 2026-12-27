/* Study records are shared. Reading, drafts and navigation belong to this tab. */
(function(root){
  'use strict';
  const key=({sid,no})=>sid+':'+no;
  const equal=(a,b)=>a===b || (a && b && typeof a==='object' && typeof b==='object' && JSON.stringify(a)===JSON.stringify(b));
  // A full snapshot is also used for imports, switching accounts and older clients.
  function merge(records,snapshot,reset=false){
    const changes=new Map();
    function visit({kind,sid,no}){
      if(!Object.hasOwn(records,kind)||!Object.hasOwn(snapshot,kind)&&!reset)return;
      const map=records[kind], before=map[sid]?.[no], after=snapshot[kind]?.[sid]?.[no];
      if(equal(before,after))return;
      const id=key({sid,no});
      if(!changes.has(id))changes.set(id,{sid,no,kinds:new Set(),before:{}});
      const row=changes.get(id);
      row.kinds.add(kind);row.before[kind]=before;
      if(after===undefined){
        delete map[sid][no];
        if(!Object.keys(map[sid]).length)delete map[sid];
      }else (map[sid]??={})[no]=after;
    }
    if(!reset&&Array.isArray(snapshot.changes)){
      for(const change of snapshot.changes)visit(change);
    }else for(const [kind,map] of Object.entries(records)){
      if(!reset&&!Object.hasOwn(snapshot,kind))continue;
      const next=snapshot[kind]||{};
      for(const sid of new Set([...Object.keys(map),...Object.keys(next)])){
        for(const no of new Set([...Object.keys(map[sid]||{}),...Object.keys(next[sid]||{})]))visit({kind,sid,no});
      }
    }
    return changes;
  }
  function impact(kinds,filter,query,savedChanged){
    const progress=kinds.has('progress');
    return {
      list:progress || (filter==='saved'&&savedChanged) || (!!query&&(kinds.has('notes')||kinds.has('ainotes'))),
      stats:progress, collections:savedChanged||progress, badgeOnly:kinds.size===1&&kinds.has('bookmarks')
    };
  }
  // Preserve an excluded current item until the learner moves. The rest of
  // the route is live, so Next skips completed work on the other device.
  function retain(items,previous,current){
    if(!current||items.includes(current))return items;
    const at=previous.indexOf(current);
    if(at<0)return items;
    const order=new Set(previous.slice(at+1));
    const next=items.findIndex(q=>order.has(q));
    const copy=items.slice();
    copy.splice(next<0?copy.length:next,0,current);
    return copy;
  }
  function create(){
    let active=false, deferred=null;
    return {
      engage(){active=true;},
      reset(){active=false;deferred=null;},
      get active(){return active;},
      get deferred(){return deferred;},
      // Ignore acknowledgements of our own writes. Unused tabs can still
      // resume at the account position until the learner starts working.
      receive(map,{owner,explicit,changed,editing}){
        if(owner||explicit){this.reset();return 'restore';}
        if(!map||!changed)return 'stay';
        if(active||editing){deferred=map;return 'offer';}
        return 'restore';
      }
    };
  }
  const api={key,merge,impact,retain,create};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.SCHStudySession=api;
})(globalThis);
