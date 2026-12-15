/* Presentation groups keep the original subject/question keys for every record. */
(function(root){
  'use strict';
  const sets=[
    {id:'lm',title:'진단검사의학',parts:['lm2','lm3','lm4']},
    {id:'pathology',title:'병리학',parts:['path','path_cheonan1','path_cheonan2']}
  ];
  const members=sets.flatMap(g=>g.parts);
  const viewId=sid=>sets.find(g=>g.parts.includes(sid))?.id||sid;
  const cursor=q=>members.includes(q.sid)?`${q.sid}-${q.no}`:String(q.no);
  const number=q=>q.displayNo || String(q.no).replace(/^pdf-0*/,'');
  function group(source){
    for(const s of source)for(const q of s.items)q.sid=s.id;
    const result=[];
    for(const s of source){
      const group=sets.find(g=>g.parts.includes(s.id));
      if(!group){result.push(s);continue;}
      if(result.some(r=>r.id===group.id))continue;
      const parts=group.parts.map(id=>source.find(p=>p.id===id)).filter(Boolean);
      const merged={id:group.id,title:group.title,hasPdf:false,members:parts.map(p=>p.id),items:parts.flatMap(p=>p.items)};
      merged.items.forEach((q,i)=>q.displayNo=String(i+1));
      result.push(merged);
    }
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
