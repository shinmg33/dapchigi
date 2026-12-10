/* Presentation groups keep the original subject/question keys for every record. */
(function(root){
  'use strict';
  const members=['lm2','lm3','lm4'];
  const viewId=sid=>members.includes(sid)?'lm':sid;
  const cursor=q=>members.includes(q.sid)?`${q.sid}-${q.no}`:String(q.no);
  const number=q=>q.displayNo || String(q.no).replace(/^pdf-0*/,'');
  function group(source){
    for(const s of source)for(const q of s.items)q.sid=s.id;
    const parts=members.map(id=>source.find(s=>s.id===id)).filter(Boolean);
    if(!parts.length)return source.slice();
    const merged={id:'lm',title:'진단검사의학',hasPdf:false,members:parts.map(s=>s.id),items:parts.flatMap(s=>s.items)};
    merged.items.forEach((q,i)=>q.displayNo=String(i+1));
    const result=[];let added=false;
    for(const s of source){if(!members.includes(s.id)){result.push(s);continue;}if(!added){result.push(merged);added=true;}}
    return result;
  }
  function find(subjects,sid,position){
    const subject=subjects.find(s=>s.id===viewId(sid));
    return subject?.items.find(q=>cursor(q)===position || (q.sid===sid && String(q.no)===String(position)));
  }
  function completion(subject,progress){
    const total=subject.items.length,solved=subject.items.filter(q=>Boolean(progress[q.sid]?.[q.no])).length;
    return {total,solved,percent:total?solved/total*100:0};
  }
  const api={members,viewId,cursor,number,group,find,completion};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.SCHSubjects=api;
  if(root.DAPCHIGI)api.subjects=group(root.DAPCHIGI.subjects);
})(globalThis);
